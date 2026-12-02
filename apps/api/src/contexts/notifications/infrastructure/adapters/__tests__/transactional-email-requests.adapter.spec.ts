import { EmailRenderContextSchema, epochMs } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { mountWithRecorder, type Mounted } from "../../../../../../e2e/support/controller-harness";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig, type TestEnv } from "../../../../../../e2e/support/test-api-env";
import { TypedConfigService } from "../../../../../config/typed-config.service";
import { CLOCK } from "../../../../../platform/application/clock.port";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import { FixedClock } from "../../../../../platform/application/__tests__/fixed-clock";
import type { EmailSendAudit } from "../../../application/ports/email-request.port";
import { EMAIL_RENDER_CONTEXT } from "../../../application/ports/notifications.tokens";
import { EmailAttemptFinalized } from "../../../domain/events/email-log-updated.event";
import { EmailRequested } from "../../../domain/events/email-requested.event";
import { AdminAlertEmailTemplate } from "../../../domain/templates/admin-alert-email.template";
import { NotificationsTransactionalPortsFactory } from "../transactional-email-requests.adapter";
import { TransactionalLegacyInboxImport } from "../transactional-legacy-inbox-import.adapter";
import { TransactionalNotify } from "../transactional-notify.adapter";
import { EmailTransport } from "../transports/email-transport";

const NOW = 1_800_000_000_000;
const RENDER = EmailRenderContextSchema.parse({ appName: "Kit", appUrl: "https://app.example.com", supportEmail: "support@example.com" });
const ALERT = new AdminAlertEmailTemplate({ to: "ops@example.com", title: "Alert", message: "Body" });

async function mountFactory(env: TestEnv): Promise<Mounted<NotificationsTransactionalPortsFactory>> {
	return mountWithRecorder(NotificationsTransactionalPortsFactory, "provider", [
		{ provide: TypedConfigService, useValue: createTestTypedConfig(env) },
		{ provide: EmailTransport, useValue: { provider: "resend" } },
		{ provide: EMAIL_RENDER_CONTEXT, useValue: RENDER },
		{ provide: CLOCK, useValue: new FixedClock(epochMs(NOW)) },
	]);
}

describe("TransactionalEmailRequests", () => {
	const prisma = new RecordingPrisma();
	let events = new TransactionalEventCollector();
	let mounted: Mounted<NotificationsTransactionalPortsFactory> | undefined;

	beforeEach(() => {
		prisma.reset();
		events = new TransactionalEventCollector();
	});

	afterEach(async () => {
		await mounted?.close();
		mounted = undefined;
	});

	async function requests(env: TestEnv): Promise<ReturnType<NotificationsTransactionalPortsFactory["create"]>> {
		mounted = await mountFactory(env);
		return mounted.instance.create(prisma.client, events);
	}

	it("builds the email, notify and legacy-import ports on the caller's transaction", async () => {
		const ports = await requests({});

		expect(ports.notifications).toBeInstanceOf(TransactionalNotify);
		expect(ports.legacyInbox).toBeInstanceOf(TransactionalLegacyInboxImport);
	});

	it("refuses props that fail the template's schema, naming every issue, and writes nothing", async () => {
		const ports = await requests({});

		const result = await ports.emailRequests.request(new AdminAlertEmailTemplate({ to: "not-an-email", title: "", message: "Body" }));

		expect(result).toMatchObject({ ok: false, reason: "invalid-props" });
		expect(JSON.stringify(result)).toContain("to: ");
		expect(prisma.operations()).toEqual([]);
	});

	it("drops an undeliverable address before writing anything", async () => {
		const ports = await requests({});

		const result = await ports.emailRequests.request(new AdminAlertEmailTemplate({ to: "load-user@rewardhub.invalid", title: "Alert", message: "Body" }));

		expect(result).toEqual({ ok: false, reason: "undeliverable" });
		expect(mounted?.recorder.callsTo("info")).toHaveLength(1);
		expect(prisma.operations()).toEqual([]);
	});

	it("writes a final sent row in noop mode and logs what would be sent", async () => {
		const ports = await requests({ EMAIL_MODE: "noop" });

		const result = await ports.emailRequests.request(ALERT);

		expect(result).toMatchObject({ ok: true, mode: "noop" });
		expect(prisma.argsOf("emailLog.createMany")).toMatchObject([{ data: [{ to: "ops@example.com", status: "sent", metadata: { mode: "noop" } }] }]);
		expect(events.take().map((event) => event.constructor)).toEqual([EmailAttemptFinalized]);
		expect(JSON.stringify(mounted?.recorder.callsTo("info"))).toContain("[noop] Would send");
	});

	it("writes a final sent row in log-only mode and logs the rendered text", async () => {
		const ports = await requests({ EMAIL_MODE: "log-only" });

		await expect(ports.emailRequests.request(ALERT)).resolves.toMatchObject({ ok: true, mode: "log-only" });
		expect(JSON.stringify(mounted?.recorder.callsTo("info"))).toContain("[log-only]");
	});

	it("queues a pending row and the durable request when sending for real", async () => {
		const ports = await requests({ EMAIL_MODE: "send", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_test" });
		mounted?.recorder.answer("tryAcquire", true).answer("enqueueEmailRequestInTransaction", "outbox-1");

		const result = await ports.emailRequests.request(ALERT);

		expect(result).toMatchObject({ ok: true, mode: "queued" });
		expect(prisma.argsOf("emailLog.createMany")).toMatchObject([{ data: [{ status: "pending", metadata: { mode: "send", provider: "resend" } }] }]);
		const [[db, request] = []] = mounted?.recorder.callsTo("enqueueEmailRequestInTransaction") ?? [];
		expect(db).toBe(prisma.client);
		expect(request).toMatchObject({ templateKey: "admin-alert" });
		expect(events.take().map((event) => event.constructor)).toEqual([EmailRequested]);
	});

	it("refuses a rate-limited recipient, and fails closed when the limiter is down", async () => {
		const ports = await requests({ EMAIL_MODE: "send", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_test" });
		mounted?.recorder.answer("tryAcquire", false);

		await expect(ports.emailRequests.request(ALERT)).resolves.toEqual({ ok: false, reason: "rate-limited" });
		mounted?.recorder.rejectWith("tryAcquire", new Error("redis down"));
		await expect(ports.emailRequests.request(ALERT)).resolves.toEqual({ ok: false, reason: "rate-limited" });
		expect(JSON.stringify(mounted?.recorder.callsTo("warn"))).toContain("Rate limit hit");
		expect(JSON.stringify(mounted?.recorder.callsTo("error"))).toContain("redis down");
		expect(prisma.operations()).toEqual([]);
	});

	it("redirects to EMAIL_TEST_TO, logging only a real redirect", async () => {
		const ports = await requests({ EMAIL_MODE: "noop", EMAIL_TEST_TO: "inbox@example.com" });

		await ports.emailRequests.request(ALERT);
		await ports.emailRequests.request(new AdminAlertEmailTemplate({ to: "inbox@example.com", title: "Alert", message: "Body" }));

		expect(prisma.argsOf("emailLog.createMany")).toMatchObject([{ data: [{ to: "inbox@example.com" }] }, { data: [{ to: "inbox@example.com" }] }]);
		expect(JSON.stringify(mounted?.recorder.callsTo("info")).match(/EMAIL_TEST_TO override/gu)).toHaveLength(1);
	});

	it("stores who triggered an audited send, with the request's details when there is one", async () => {
		const ports = await requests({ EMAIL_MODE: "noop" });
		const audit: EmailSendAudit = { trigger: "admin-test-send", actorUserId: "u-1" };
		mounted?.recorder.answerNow("current", { correlationId: "corr-1", ip: "203.0.113.1", userAgent: "UA", principal: { impersonatorId: "u-9" } });

		await ports.emailRequests.request(ALERT, { audit });
		mounted?.recorder.answerNow("current", { correlationId: "corr-2", principal: null });
		await ports.emailRequests.request(ALERT, { audit });
		mounted?.recorder.answerNow("current", undefined);
		await ports.emailRequests.request(ALERT, { audit });

		const rows = prisma.argsOf("emailLog.createMany");
		expect(rows).toMatchObject([
			{
				data: [
					{
						metadata: {
							mode: "noop",
							trigger: "admin-test-send",
							actorUserId: "u-1",
							correlationId: "corr-1",
							ipAddress: "203.0.113.1",
							userAgent: "UA",
							impersonatorUserId: "u-9",
						},
					},
				],
			},
			{ data: [{ metadata: { mode: "noop", trigger: "admin-test-send", actorUserId: "u-1", correlationId: "corr-2" } }] },
			{ data: [{ metadata: { mode: "noop", trigger: "admin-test-send", actorUserId: "u-1" } }] },
		]);
		// Only the first request carried an address, a user agent and an impersonator; only two had a request at all.
		const written = JSON.stringify(rows);
		expect(written.match(/"ipAddress"/gu)).toHaveLength(1);
		expect(written.match(/"userAgent"/gu)).toHaveLength(1);
		expect(written.match(/"impersonatorUserId"/gu)).toHaveLength(1);
		expect(written.match(/"correlationId"/gu)).toHaveLength(2);
	});
});
