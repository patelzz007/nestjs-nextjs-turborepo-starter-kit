import type { Prisma } from "@prisma/client";
import { epochMs, QUEUE_NAMES } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import type { BoundInTransactionHandler } from "../../../../platform/application/events/in-transaction-event-handler";
import type { IntegrationEventMapper } from "../../../../platform/application/events/integration-event-mapper";
import { TransactionalEventCollector } from "../../../../platform/application/events/transactional-event-collector";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import type { MaintenanceSchedulerQueue } from "../../../../platform/infrastructure/jobs/maintenance-scheduler";
import type { MaintenanceSchedulerRegistry } from "../../../../platform/infrastructure/jobs/maintenance-scheduler.registry";
import type { ConsumerClaimant } from "../../../identity/public-api";
import type { NotificationsTransactionalPorts } from "../../../notifications/public-api";
import type { ClaimCodesPort } from "../../application/ports/claim-codes.port";
import { IdentityClaimantAdapter, ReferralsAttributionAdapter } from "../adapters/claimant.adapter";
import { UuidClaimIdGenerator } from "../adapters/uuid-claim-id.generator";
import { ClaimsRegistrations } from "../claims-registrations";
import { ClaimsIntegrationEventsMapper } from "../outbox/claims-integration-events.mapper";
import { ClaimsScopeFactory } from "../persistence/claims-scope.factory";
import { claimsEraser } from "../personal-data/claims-erasure";
import { ClaimsPersonalDataExporter } from "../personal-data/claims-personal-data.exporter";
import { ClaimsExpiryScheduler } from "../queue/claims-expiry.scheduler";
import { ClaimsQueueModule } from "../queue/claims-queue.module";
import { claimsQueueImports } from "../queue/claims-queue.wiring";

const USER = "11111111-1111-4111-8111-111111111111";
const REWARD = "22222222-2222-4222-8222-222222222222";
const NOW = epochMs(1_800_000_000_000);
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const NOT_USED = new Error("not used while wiring");
const PERSON: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const QUEUE: MaintenanceSchedulerQueue = {
	getJobSchedulers: () => Promise.reject(NOT_USED),
	removeJobScheduler: () => Promise.reject(NOT_USED),
	getJobs: () => Promise.reject(NOT_USED),
	upsertJobScheduler: () => Promise.reject(NOT_USED),
};
const CODES: ClaimCodesPort = {
	issueClaimCodes: () => {
		throw NOT_USED;
	},
	issueOtp: () => {
		throw NOT_USED;
	},
	hashOtp: () => {
		throw NOT_USED;
	},
	lookupCandidates: () => {
		throw NOT_USED;
	},
};

/** Notifications' ports that are only wired here, never called. */
function unusedNotifications(): NotificationsTransactionalPorts {
	return {
		emailRequests: { request: () => Promise.reject(NOT_USED) },
		notifications: { notify: () => Promise.reject(NOT_USED) },
		legacyInbox: { import: () => Promise.reject(NOT_USED) },
	};
}

describe("claims' registrations and wiring", () => {
	it("registers its five in-transaction reactions and its outbox mapper", () => {
		const handlers: BoundInTransactionHandler<Prisma.TransactionClient>[] = [];
		const mappers: IntegrationEventMapper[] = [];

		new ClaimsRegistrations(
			{ register: (handler: BoundInTransactionHandler<Prisma.TransactionClient>): void => void handlers.push(handler) },
			{ create: unusedNotifications },
			{ register: (mapper: IntegrationEventMapper): void => void mappers.push(mapper) },
			CODES,
			new UuidClaimIdGenerator(),
		).onModuleInit();

		expect(handlers).toHaveLength(5);
		expect(mappers.map((mapper: IntegrationEventMapper): boolean => mapper instanceof ClaimsIntegrationEventsMapper)).toStrictEqual([true]);
	});

	it("builds the claims scope on one transaction", () => {
		const prisma = new RecordingPrisma();
		const events = new TransactionalEventCollector();
		const notifications = unusedNotifications();

		const scope = new ClaimsScopeFactory({ create: (): NotificationsTransactionalPorts => notifications }).create(prisma.client, events);

		expect(scope.events).toBe(events);
		expect(scope.notify).toBe(notifications.notifications);
		expect(scope.legacyInbox).toBe(notifications.legacyInbox);
		expect(scope.emails).toBe(notifications.emailRequests);
	});

	it("imports the BullMQ workers only when Redis is configured", () => {
		expect(claimsQueueImports("redis://localhost:6379")).toStrictEqual([ClaimsQueueModule]);
		expect(claimsQueueImports(undefined)).toStrictEqual([]);
	});

	it("mints UUID v7 claim ids", () => {
		expect(new UuidClaimIdGenerator().next()).toMatch(UUID_V7);
	});

	it("schedules the expiry sweeps and the referrer-credit email sweep only on BullMQ", () => {
		const added: string[] = [];
		const schedulers: Pick<MaintenanceSchedulerRegistry, "add"> = {
			add: (_queue, definition): void => {
				added.push(`${definition.queueName}:${definition.schedulerId}:${String(definition.everyMs)}`);
			},
		};

		new ClaimsExpiryScheduler(schedulers, { useBullMq: false }, QUEUE, QUEUE, QUEUE, QUEUE).onModuleInit();
		expect(added).toStrictEqual([]);

		new ClaimsExpiryScheduler(schedulers, { useBullMq: true }, QUEUE, QUEUE, QUEUE, QUEUE).onModuleInit();
		expect(added).toStrictEqual([
			`${QUEUE_NAMES.claimsExpirePending}:claims-expire-pending:600000`,
			`${QUEUE_NAMES.claimsExpireReferrer}:claims-expire-referrer:600000`,
			`${QUEUE_NAMES.claimsExpireHolds}:claims-expire-holds:60000`,
			`${QUEUE_NAMES.rewardsReferralCreditNotify}:rewards-referral-credit-notify:60000`,
		]);
	});
});

describe("claims' adapters over other contexts", () => {
	it("reads, locks, names and verifies the claimant through identity", async () => {
		const claimant: ConsumerClaimant = { email: "ann@acme.test", phone: null, phoneVerifiedAt: null, pendingAttributionToken: null, pendingAttributionExpiresAt: null };
		const asked: string[] = [];
		const adapter = new IdentityClaimantAdapter({
			findClaimant: (userId: string, options: { readonly lock: boolean }): Promise<ConsumerClaimant | null> => {
				asked.push(`${userId}:${String(options.lock)}`);
				return Promise.resolve(claimant);
			},
			displayName: (): Promise<string | null> => Promise.resolve("Ann"),
			markPhoneVerified: (userId: string, phone: string): Promise<void> => {
				asked.push(`${userId}:${phone}`);
				return Promise.resolve();
			},
		});

		await expect(adapter.profile(USER)).resolves.toBe(claimant);
		await expect(adapter.lockForClaim(USER)).resolves.toBe(claimant);
		await expect(adapter.displayName(USER)).resolves.toBe("Ann");
		await adapter.recordVerifiedPhone(USER, "+60123456789", NOW);
		expect(asked).toStrictEqual([`${USER}:false`, `${USER}:true`, `${USER}:+60123456789`]);
	});

	it("attaches a referee through referrals", async () => {
		const adapter = new ReferralsAttributionAdapter({ attachReferee: (token: string): Promise<string | null> => Promise.resolve(token === "tok" ? "referral-1" : null) });

		await expect(adapter.attach("tok", REWARD, USER)).resolves.toBe("referral-1");
		await expect(adapter.attach("other", REWARD, USER)).resolves.toBeNull();
	});
});

describe("claims' personal data", () => {
	it("erases one-time codes and reward notices and clears the referee IP, keeping the claims", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("rewardOtpChallenge.deleteMany", { count: 2 }).answer("rewardNotification.deleteMany", { count: 1 }).answer("rewardReferral.updateMany", { count: 1 });

		await expect(
			claimsEraser(prisma.transactions()).erase({ userId: USER, email: "ann@acme.test", actor: systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "erasure", null) }),
		).resolves.toBe(4);
		expect(prisma.argsOf("rewardReferral.updateMany")).toStrictEqual([{ where: { refereeUserId: USER }, data: { refereeIp: null } }]);
	});

	it("exports every claim (never its code hashes) and redemption", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("rewardClaim.findMany", [{ id: "claim-1", claimedAt: BigInt(NOW) }]).answer("rewardRedemption.findMany", [{ id: "redemption-1" }, { id: "redemption-2" }]);

		const exported = await new ClaimsPersonalDataExporter(prisma.transactions()).export({ actor: PERSON, userId: USER });

		expect(exported.records).toBe(3);
		expect(prisma.argsOf("rewardClaim.findMany")).toMatchObject([{ where: { userId: USER }, omit: { redemptionTokenHash: true, backupCodeHash: true } }]);
	});
});
