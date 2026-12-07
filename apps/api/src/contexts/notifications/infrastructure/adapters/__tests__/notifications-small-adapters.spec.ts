import { Test } from "@nestjs/testing";
import type { EmailSendJob } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { mountWithRecorder } from "../../../../../../e2e/support/controller-harness";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { RecordingRateLimiter } from "../../../../../../e2e/support/recording-rate-limiter";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { TypedConfigService } from "../../../../../config/typed-config.service";
import { RequestContextService } from "../../../../../platform/infrastructure/context/request-context";
import { LogService } from "@kit/logging";
import { requestLogFieldsSource } from "../../../../../platform/infrastructure/logging/logs.module";
import type { LegacyInboxNotice } from "../../../application/ports/legacy-inbox-import.port";
import { DisabledEmailQueueService, EmailQueueService } from "../email-queue.adapter";
import { EMAIL_RECIPIENT_POLICY, EmailRecipientRateLimiter } from "../email-recipient-rate-limiter.adapter";
import { EmailRequestRelayAdapter } from "../email-request-relay.adapter";
import { maskEmail } from "../mask-email";
import { NotificationsHealthIndicator } from "../notifications-health.adapter";
import { legacyDedupeKey, TransactionalLegacyInboxImport } from "../transactional-legacy-inbox-import.adapter";
import { EmailTransport } from "../transports/email-transport";
import { emailTransportProvider } from "../transports/email-transport.provider";
import { MailpitEmailTransport } from "../transports/mailpit-email.transport";

const JOB: EmailSendJob = { emailLogId: "55555555-5555-4555-8555-555555555555", templateKey: "verification", props: { code: "123456" } };

describe("EmailQueueService", () => {
	it("is enabled with BullMQ and queues each email log once, by its id", async () => {
		const mounted = await mountWithRecorder(EmailQueueService, "provider", [
			{ provide: TypedConfigService, useValue: createTestTypedConfig({ REDIS_URL: "redis://localhost:6379" }) },
		]);
		const queue = mounted.instance;

		expect(queue.isEnabled()).toBe(true);
		mounted.recorder.answer("add", { id: "job-1" });
		await expect(queue.enqueue(JOB)).resolves.toBe("job-1");
		mounted.recorder.answer("add", {});
		await expect(queue.enqueue(JOB)).resolves.toBe(JOB.emailLogId);
		expect(mounted.recorder.callsTo("add")).toMatchObject([
			["send", JOB, { jobId: JOB.emailLogId }],
			["send", JOB, { jobId: JOB.emailLogId }],
		]);
		await mounted.close();
	});

	it("is never enabled without Redis, and refuses to queue", async () => {
		const disabled = new DisabledEmailQueueService();

		expect(disabled.isEnabled()).toBe(false);
		await expect(disabled.enqueue()).rejects.toThrow("Email queue is disabled");
	});
});

describe("EmailRecipientRateLimiter", () => {
	it("lets every send through when the limit is off", async () => {
		const limiter = new RecordingRateLimiter();
		const recipients = new EmailRecipientRateLimiter({ email: createTestTypedConfig({ EMAIL_RATE_LIMIT_PER_MINUTE: "0" }).email }, limiter);

		await expect(recipients.tryAcquire("ann@example.com")).resolves.toBe(true);
		expect(limiter.decisions).toHaveLength(0);
	});

	it("counts each send against the recipient's minute window", async () => {
		const limiter = new RecordingRateLimiter();
		const recipients = new EmailRecipientRateLimiter({ email: createTestTypedConfig({ EMAIL_RATE_LIMIT_PER_MINUTE: "1" }).email }, limiter);

		await expect(recipients.tryAcquire("ann@example.com")).resolves.toBe(true);
		await expect(recipients.tryAcquire("ann@example.com")).resolves.toBe(false);
		expect(limiter.policiesCounted()).toEqual([EMAIL_RECIPIENT_POLICY, EMAIL_RECIPIENT_POLICY]);
	});
});

describe("maskEmail", () => {
	it("keeps a few characters of the local part and the whole domain", () => {
		expect(maskEmail("jamie@example.com")).toBe("jam***@example.com");
		expect(maskEmail("al@example.com")).toBe("a***@example.com");
	});

	it("masks an address with no local part, or no @ at all, entirely", () => {
		expect(maskEmail("@example.com")).toBe("***");
		expect(maskEmail("not-an-address")).toBe("***");
	});
});

describe("NotificationsHealthIndicator", () => {
	const prisma = new RecordingPrisma();
	const health = new NotificationsHealthIndicator(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("is healthy while the email log answers with a row", async () => {
		prisma.answer("emailLog.findFirst", { id: "log-1" }, null);

		await expect(health.isHealthy()).resolves.toBe(true);
		await expect(health.isHealthy()).resolves.toBe(false);
	});

	it("is unhealthy when the email log cannot be read", async () => {
		prisma.rejectWith("emailLog.findFirst", new Error("down"));

		await expect(health.isHealthy()).resolves.toBe(false);
	});

	it("reports the totals, failures and the newest email", async () => {
		prisma.answer("emailLog.count", 10, 2).answer("emailLog.findFirst", { createdAt: BigInt(5) }, null);

		await expect(health.getReport()).resolves.toEqual({ healthy: true, totalEmails: 10, failedEmails: 2, lastEmail: BigInt(5) });
		await expect(health.getReport()).resolves.toMatchObject({ healthy: true, lastEmail: null });
		expect(prisma.argsOf("emailLog.count")).toContainEqual({ where: { status: "failed" } });
	});

	it("reports unhealthy, with nothing counted, when the log cannot be read", async () => {
		prisma.rejectWith("emailLog.count", new Error("down"));

		await expect(health.getReport()).resolves.toEqual({ healthy: false, totalEmails: 0, failedEmails: 0, lastEmail: null });
	});
});

describe("TransactionalLegacyInboxImport", () => {
	it("imports each legacy notice once, already fanned out, with its inbox row", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("notification.createMany", { count: 1 }, { count: 0 }, { count: 1 });
		const notice: LegacyInboxNotice = {
			legacyId: "legacy-1",
			userId: "u-1",
			surface: "CUSTOMER",
			title: "Approved",
			body: "Your reward",
			link: null,
			readAt: null,
			createdAt: 1,
		};

		const imported = await new TransactionalLegacyInboxImport(prisma.client).import(
			[notice, { ...notice, legacyId: "legacy-2" }, { ...notice, legacyId: "legacy-3", surface: "MERCHANT", readAt: 2 }],
			10,
		);

		expect(imported).toBe(2);
		expect(prisma.argsOf("notification.createMany")).toMatchObject([
			{ data: [{ dedupeKey: legacyDedupeKey("legacy-1"), fannedOutAt: BigInt(10), createdAt: BigInt(1), recipientUserId: "u-1" }], skipDuplicates: true },
			{ data: [{ dedupeKey: "legacy:legacy-2" }] },
			{ data: [{ dedupeKey: "legacy:legacy-3" }] },
		]);
		expect(prisma.argsOf("inAppNotification.create")).toMatchObject([
			{ data: { userId: "u-1", surface: "CUSTOMER", icon: "gift", readAt: null } },
			{ data: { surface: "MERCHANT", readAt: BigInt(2) } },
		]);
	});
});

describe("emailTransportProvider", () => {
	it("builds the transport EMAIL_PROVIDER names", async () => {
		const moduleRef = await Test.createTestingModule({
			providers: [
				emailTransportProvider,
				{ provide: TypedConfigService, useValue: createTestTypedConfig({ EMAIL_PROVIDER: "mailpit" }) },
				{ provide: LogService, useValue: new LogService(requestLogFieldsSource(new RequestContextService())) },
			],
		}).compile();

		expect(moduleRef.get(EmailTransport)).toBeInstanceOf(MailpitEmailTransport);
		await moduleRef.close();
	});
});

describe("adapters mounted through Nest", () => {
	it("injects the relay's outbox service", async () => {
		const mounted = await mountWithRecorder(EmailRequestRelayAdapter, "provider");

		await mounted.instance.relayNow("outbox-2");

		expect(mounted.recorder.callsTo("relayOne")).toEqual([["outbox-2"]]);
		await mounted.close();
	});
});
