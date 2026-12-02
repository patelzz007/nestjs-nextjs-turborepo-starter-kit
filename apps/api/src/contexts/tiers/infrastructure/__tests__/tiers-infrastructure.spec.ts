import { DEFAULT_TIER_RULES, epochMs, type CustomerTier } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import { TransactionalEventCollector } from "../../../../platform/application/events/transactional-event-collector";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import type { CustomerTierAccessPort } from "../../../../platform/application/ports/customer-tier-access.port";
import { CorruptAggregateStateError } from "../../../../platform/domain/errors/corrupt-aggregate-state.error";
import { DEPLOYMENT_WIDE, type FeatureFlags, type FlagCheckSubject, type SubjectFactSource } from "../../../feature-flags/public-api";
import type { NotifyRequest, NotifyResult, NotifyTransactionalPort } from "../../../notifications/public-api";
import { CustomerTierStanding } from "../../domain/aggregates/customer-tier-standing.aggregate";
import { CustomerTierDemoted, CustomerTierDemotionWarned, CustomerTierPromoted } from "../../domain/events/tier.events";
import { TierNoticesAdapter } from "../adapters/tier-notices.adapter";
import { PRISMA_TIER_SNAPSHOT_FACTORY } from "../adapters/tier-snapshot.adapter";
import { TiersAvailabilityAdapter } from "../adapters/tiers-availability.adapter";
import { PrismaTierReviewCandidates } from "../persistence/prisma-tier-review-candidates";
import { PrismaTierSettingsStore } from "../persistence/prisma-tier-settings.store";
import { PrismaTierStandingRepository } from "../persistence/prisma-tier-standing.repository";
import { PrismaTierReadRepository } from "../persistence/prisma-tier.read-repository";
import { TiersScopeFactory } from "../persistence/tiers-scope.factory";
import { TiersPersonalDataExporter, tiersEraser } from "../personal-data/tiers-personal-data";
import { TiersAccessModule } from "../tiers-access.module";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const LAST = "33333333-3333-4333-8333-333333333333";
const TENANT = "44444444-4444-4444-8444-444444444444";
const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
/** Redemptions a test customer needs for Silver under the default rules. */
const REDEMPTIONS_FOR_SILVER = DEFAULT_TIER_RULES.silverThreshold;
const PERSON: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: TENANT,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const STANDING_ROW = {
	id: "standing-1",
	userId: USER,
	tier: "SILVER",
	countedRedemptions: 12,
	promotedAt: BigInt(NOW),
	holdUntil: BigInt(LATER),
	demotionWarningTier: null,
	demotionDueAt: null,
	demotionWarnedAt: null,
	evaluatedAt: BigInt(NOW),
};
const WARNED_ROW = { ...STANDING_ROW, promotedAt: null, holdUntil: null, demotionWarningTier: "BRONZE", demotionDueAt: BigInt(LATER), demotionWarnedAt: BigInt(NOW) };

/** Records each notice's dedupe key. */
class RecordingNotify implements NotifyTransactionalPort {
	public readonly keys: string[] = [];

	public notify<TPayload>(request: NotifyRequest<TPayload>): Promise<NotifyResult> {
		this.keys.push(request.dedupeKey);
		return Promise.resolve({ duplicate: false, notificationId: `n-${String(this.keys.length)}` });
	}
}

describe("tiers' adapters", () => {
	it("sends one notice per tier change, keyed by what changed", async () => {
		const notify = new RecordingNotify();
		const notices = new TierNoticesAdapter(notify);

		await notices.send(new CustomerTierPromoted(NOW, USER, "BRONZE", "SILVER", LATER));
		await notices.send(new CustomerTierDemotionWarned(NOW, USER, "SILVER", "BRONZE", LATER, 2));
		await notices.send(new CustomerTierDemoted(NOW, USER, "SILVER", "BRONZE"));

		expect(notify.keys).toStrictEqual([`tier-promoted:${USER}:${String(NOW)}`, `tier-warning:${USER}:${String(LATER)}`, `tier-demoted:${USER}:${String(NOW)}`]);
	});

	it("reads a customer's stored tier at the till, Bronze without a standing", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("customerTierStanding.findFirst", { tier: "GOLD" }, null);
		const snapshot = PRISMA_TIER_SNAPSHOT_FACTORY.forTransaction(prisma.client);

		await expect(snapshot.tierOf(USER)).resolves.toBe("GOLD");
		await expect(snapshot.tierOf(USER)).resolves.toBe("BRONZE");
	});

	it("asks the customer-tiers flag for everyone at once", async () => {
		const asked: FlagCheckSubject[] = [];
		const flags: FeatureFlags = {
			isOn: (key, subject): Promise<boolean> => {
				asked.push(subject);
				return Promise.resolve(key === "customer-tiers");
			},
		};

		await expect(new TiersAvailabilityAdapter(flags).isOn()).resolves.toBe(true);
		expect(asked).toStrictEqual([DEPLOYMENT_WIDE]);
	});

	it("supplies a customer's tier to flag rules, null while tiers are off", async () => {
		const answers: (ReadonlyMap<string, CustomerTier> | null)[] = [new Map([[USER, "GOLD"]]), null];
		const access: CustomerTierAccessPort = {
			accessFor: () => Promise.resolve({ kind: "on", tier: "BRONZE" }),
			tiersOf: () => Promise.resolve(answers.shift() ?? null),
		};
		const sources: SubjectFactSource[] = [];
		new TiersAccessModule(
			{
				register: (source: SubjectFactSource): void => {
					sources.push(source);
				},
			},
			access,
		).onModuleInit();
		const [source] = sources;

		await expect(source?.customerTier?.(USER)).resolves.toBe("GOLD");
		await expect(source?.customerTier?.(USER)).resolves.toBeNull();
	});

	it("builds the tiers scope on one transaction", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("customerTierSettings.findFirst", null).answer("$queryRaw", []);
		const events = new TransactionalEventCollector();
		const notify = new RecordingNotify();
		const scope = new TiersScopeFactory({ create: (): { notifications: NotifyTransactionalPort } => ({ notifications: notify }) }).create(prisma.client, events);

		await expect(scope.rules.current()).resolves.toStrictEqual(DEFAULT_TIER_RULES);
		await expect(scope.redemptions.countedSince(USER, NOW)).resolves.toStrictEqual([]);
		expect(scope.standings).toBeInstanceOf(PrismaTierStandingRepository);
	});
});

describe("PrismaTierStandingRepository", () => {
	const prisma = new RecordingPrisma();
	const standings = new PrismaTierStandingRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("locks the customer, then loads their standing, a fresh one, or a warned one", async () => {
		prisma.answer("customerTierStanding.findFirst", STANDING_ROW, null, WARNED_ROW);

		await expect(standings.lockForEvaluation(USER)).resolves.toMatchObject({ userId: USER });
		expect((await standings.lockForEvaluation(USER)).snapshot()).toMatchObject({ tier: "BRONZE", evaluatedAt: null });
		expect((await standings.lockForEvaluation(USER)).snapshot().warning).toStrictEqual({ toTier: "BRONZE", dueAt: LATER, warnedAt: NOW });
		expect(prisma.sqlOf("$executeRaw").some((sql: string): boolean => sql.includes("pg_advisory_xact_lock"))).toBe(true);
	});

	it("refuses a row with only part of a warning", async () => {
		prisma.answer("customerTierStanding.findFirst", { ...WARNED_ROW, demotionWarnedAt: null });

		await expect(standings.lockForEvaluation(USER)).rejects.toBeInstanceOf(CorruptAggregateStateError);
	});

	it("writes nothing for a standing never evaluated", async () => {
		await standings.save(CustomerTierStanding.fresh(USER));

		expect(prisma.operations()).toStrictEqual([]);
	});

	it("creates a first standing with its promotion, and updates an existing one with its warning", async () => {
		prisma.answer("customerTierStanding.findFirst", null, { id: "standing-1" });
		const promoted = CustomerTierStanding.fresh(USER);
		promoted.afterRedemption(
			Array.from({ length: REDEMPTIONS_FOR_SILVER }, (): { tenantId: string; redeemedAt: typeof NOW } => ({ tenantId: TENANT, redeemedAt: NOW })),
			DEFAULT_TIER_RULES,
			NOW,
		);
		const warned = CustomerTierStanding.rehydrate({
			userId: USER,
			tier: "SILVER",
			countedRedemptions: 1,
			promotedAt: null,
			holdUntil: null,
			warning: { toTier: "BRONZE", dueAt: LATER, warnedAt: NOW },
			evaluatedAt: NOW,
		});

		await standings.save(promoted);
		await standings.save(warned);

		expect(prisma.argsOf("customerTierStanding.create")).toMatchObject([{ data: { userId: USER, tier: "SILVER", demotionWarningTier: null, evaluatedAt: BigInt(NOW) } }]);
		expect(prisma.argsOf("customerTierChange.createMany")).toMatchObject([{ data: [{ userId: USER, fromTier: "BRONZE", toTier: "SILVER" }] }]);
		expect(prisma.argsOf("customerTierStanding.update")).toStrictEqual([
			{
				where: { id: "standing-1" },
				data: {
					tier: "SILVER",
					countedRedemptions: 1,
					promotedAt: null,
					holdUntil: null,
					demotionWarningTier: "BRONZE",
					demotionDueAt: BigInt(LATER),
					demotionWarnedAt: BigInt(NOW),
					evaluatedAt: BigInt(NOW),
				},
			},
		]);
	});
});

describe("the tier reads", () => {
	const prisma = new RecordingPrisma();
	const reads = new PrismaTierReadRepository(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("reads a standing with or without a hold and a warning, or none", async () => {
		prisma.answer("customerTierStanding.findFirst", STANDING_ROW, WARNED_ROW, null);

		await expect(reads.standingOf(PERSON, USER)).resolves.toStrictEqual({ tier: "SILVER", countedRedemptions: 12, holdUntil: LATER, warning: null, evaluatedAt: NOW });
		await expect(reads.standingOf(PERSON, USER)).resolves.toMatchObject({ holdUntil: null, warning: { toTier: "BRONZE", dueAt: LATER } });
		await expect(reads.standingOf(PERSON, USER)).resolves.toBeNull();
	});

	it("reads the history, the counted redemptions and the merchants' names", async () => {
		prisma
			.answer("customerTierChange.findMany", [{ id: "change-1", fromTier: "BRONZE", toTier: "SILVER", reason: "PROMOTION", countedRedemptions: 10, occurredAt: BigInt(NOW) }])
			.answer("$queryRaw", [{ tenantId: TENANT, redeemedAt: BigInt(NOW) }])
			.answer("tenant.findMany", [{ id: TENANT, displayName: "Kopi Corner" }]);

		await expect(reads.historyOf(PERSON, USER, 1)).resolves.toStrictEqual([
			{ id: "change-1", fromTier: "BRONZE", toTier: "SILVER", reason: "PROMOTION", countedRedemptions: 10, occurredAt: NOW },
		]);
		await expect(reads.countedSince(PERSON, USER, NOW)).resolves.toStrictEqual([{ tenantId: TENANT, redeemedAt: NOW }]);
		await expect(reads.tenantNames(PERSON, [])).resolves.toStrictEqual(new Map());
		await expect(reads.tenantNames(PERSON, [TENANT])).resolves.toStrictEqual(new Map([[TENANT, "Kopi Corner"]]));
	});

	it("counts the customers at each tier, and reads stored tiers", async () => {
		prisma
			.answer("customerTierStanding.groupBy", [{ tier: "GOLD", _count: { _all: 2 } }])
			.answer("$queryRaw", [{ customers: 9 }])
			.answer("customerTierStanding.findMany", [{ userId: USER, tier: "DIAMOND" }]);

		await expect(reads.distribution(PERSON)).resolves.toStrictEqual({ aboveBronze: new Map([["GOLD", 2]]), customers: 9 });
		await expect(reads.storedTiersOf([USER])).resolves.toStrictEqual(new Map([[USER, "DIAMOND"]]));
	});

	it("merges the nightly review's two sources in id order, from the start or after a cursor", async () => {
		prisma.answer("customerTierStanding.findMany", [{ userId: LAST }, { userId: USER }]).answer("rewardRedemption.findMany", [{ userId: USER }, { userId: OTHER }]);
		const candidates = new PrismaTierReviewCandidates(prisma.transactions());

		await expect(candidates.page(null, 2, NOW)).resolves.toStrictEqual([USER, OTHER]);
		await expect(candidates.page(USER, 2, NOW)).resolves.toStrictEqual([USER, OTHER]);
		expect(prisma.argsOf("rewardRedemption.findMany")).toMatchObject([{ where: { userId: {} } }, { where: { userId: { gt: USER } } }]);
	});
});

describe("PrismaTierSettingsStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaTierSettingsStore(prisma.transactions());
	const RULES_ROW = { ...DEFAULT_TIER_RULES, silverThreshold: 5, reason: "Launch", updatedAt: BigInt(NOW) };

	beforeEach(() => {
		prisma.reset();
	});

	it("reads the defaults before the first change, and who changed them since", async () => {
		prisma
			.answer("customerTierSettings.findFirst", null, { ...RULES_ROW, updatedBy: USER }, { ...RULES_ROW, updatedBy: USER }, { ...RULES_ROW, updatedBy: null })
			.answer("user.findFirst", { fullName: "Ann Lee" }, null);

		await expect(store.rules()).resolves.toStrictEqual(DEFAULT_TIER_RULES);
		await expect(store.settings(PERSON)).resolves.toMatchObject({ silverThreshold: 5, reason: "Launch", updatedAt: NOW, updatedByName: "Ann Lee" });
		await expect(store.settings(PERSON)).resolves.toMatchObject({ updatedByName: null });
		await expect(store.settings(PERSON)).resolves.toMatchObject({ updatedByName: null });
		expect(prisma.callsTo("user.findFirst")).toHaveLength(2);
	});

	it("reads the defaults with no editor when nothing was ever saved", async () => {
		prisma.answer("customerTierSettings.findFirst", null);

		await expect(store.settings(PERSON)).resolves.toStrictEqual({ ...DEFAULT_TIER_RULES, reason: null, updatedAt: null, updatedByName: null });
	});

	it("saves the rules with the reason and the editor, then reads them back", async () => {
		prisma.answer("customerTierSettings.findFirst", { ...RULES_ROW, updatedBy: USER }).answer("user.findFirst", { fullName: "Ann Lee" });

		await expect(store.save(PERSON, { ...DEFAULT_TIER_RULES, silverThreshold: 5, reason: "Launch" }, NOW)).resolves.toMatchObject({ silverThreshold: 5 });
		expect(prisma.argsOf("customerTierSettings.upsert")).toMatchObject([
			{ create: { key: "default", silverThreshold: 5, reason: "Launch", createdBy: USER }, update: { silverThreshold: 5, updatedBy: USER } },
		]);
	});
});

describe("tiers' personal data", () => {
	it("exports the person's standing and history", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("customerTierStanding.findMany", [{ id: "standing-1" }]).answer("customerTierChange.findMany", [{ id: "change-1" }, { id: "change-2" }]);

		await expect(new TiersPersonalDataExporter(prisma.transactions()).export({ actor: PERSON, userId: USER })).resolves.toMatchObject({ records: 3 });
	});

	it("erases the person's standing and history", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("customerTierChange.deleteMany", { count: 2 }).answer("customerTierStanding.deleteMany", { count: 1 });

		await expect(
			tiersEraser(prisma.transactions()).erase({ userId: USER, email: "ann@acme.test", actor: systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "erasure", null) }),
		).resolves.toBe(3);
	});
});
