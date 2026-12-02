import { epochMs, MerchantApiKeyListQuerySchema, MerchantRedemptionListQuerySchema, MerchantTerminalListQuerySchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../platform/application/actor-context";
import { TransactionalEventCollector } from "../../../../platform/application/events/transactional-event-collector";
import type { IntegrationEventMapper } from "../../../../platform/application/events/integration-event-mapper";
import type { MerchantAccessGrant } from "../../../../platform/application/ports/authorization.port";
import type { CustomerTierSnapshotPort } from "../../../../platform/application/ports/customer-tier-snapshot.port";
import { LIVE_ROW_FIELDS } from "../../../../platform/infrastructure/persistence/__tests__/base-row-fields";
import { RewardCodeHasher } from "../../../../platform/infrastructure/crypto/reward-code-hasher";
import { PrismaReadExecutor } from "../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import type { FeatureFlags, FlagCheckSubject } from "../../../feature-flags/public-api";
import { TenantApiKey } from "../../domain/aggregates/tenant-api-key.aggregate";
import { TenantTerminal } from "../../domain/aggregates/tenant-terminal.aggregate";
import { PRISMA_REDEMPTION_CUSTOMER_FACTORY, PrismaRedemptionCustomer } from "../adapters/prisma-redemption-customer";
import { UuidPosIdGenerator } from "../adapters/uuid-pos-id.generator";
import { FeatureFlagTillRedemptionGate } from "../feature-flags/feature-flag-till-redemption.gate";
import { PosIntegrationEventsMapper } from "../outbox/pos-integration-events.mapper";
import {
	buildApiKeyListOrder,
	buildApiKeyListWhere,
	buildRedemptionListWhere,
	buildTerminalListOrder,
	buildTerminalListWhere,
	locationIdInFilter,
} from "../persistence/pos-list-queries";
import { PosScopeFactory } from "../persistence/pos-scope.factory";
import { PrismaCodeLockoutRepository } from "../persistence/prisma-code-lockout.repository";
import { PrismaApiKeyReadRepository, PrismaRedemptionReadRepository, PrismaTerminalReadRepository } from "../persistence/prisma-pos.read-repositories";
import { PrismaTenantApiKeyRepository } from "../persistence/prisma-tenant-api-key.repository";
import { PrismaTenantTerminalRepository } from "../persistence/prisma-tenant-terminal.repository";
import { PrismaTerminalView } from "../persistence/prisma-terminal.view";
import { PosRegistrations } from "../pos-registrations";

const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
const TENANT = "org-1";
/** The one version of the code-hashing key ring in these tests. */
const KEY_VERSION = 1;
const ALL_STORES: MerchantAccessGrant = { tenantId: TENANT, locationScope: "ALL_LOCATIONS", locationIds: [] };
const STORE_A: MerchantAccessGrant = { tenantId: TENANT, locationScope: "SELECTED", locationIds: ["store-a"] };
const MEMBER: ActorContext = {
	kind: "user",
	userId: "member-1",
	sessionId: "session-1",
	tenantId: TENANT,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};

const TERMINAL_ROW = {
	...LIVE_ROW_FIELDS,
	id: "terminal-1",
	tenantId: TENANT,
	locationId: "store-a",
	terminalId: "TERM-AAAA2222",
	label: "Front till",
	apiKeyId: null,
	createdByUserId: "member-1",
	pairingCodeHash: null,
	pairingCodeExpiresAt: null,
	pairingCodeIssuedByUserId: null,
	pairingCodeIssuedAt: null,
	pairedAt: null,
	lastSeenAt: null,
	createdAt: BigInt(NOW),
	updatedAt: BigInt(NOW),
	location: { name: "Store A" },
	apiKey: null,
};
const KEY_ROW = {
	...LIVE_ROW_FIELDS,
	id: "key-1",
	tenantId: TENANT,
	locationId: null,
	location: null,
	name: "Integration",
	keyHash: "hash",
	keyPrefix: "mk_live_abc",
	scope: "INTEGRATION",
	createdByUserId: "member-1",
	revokedAt: BigInt(NOW),
	createdAt: BigInt(NOW),
	updatedAt: BigInt(NOW),
};
const REDEMPTION_ROW = {
	id: "redemption-1",
	userId: "customer-1",
	redeemedAt: BigInt(NOW),
	terminalId: null,
	redemptionMethod: "SCAN",
	claim: { reward: { title: "Free latte" } },
};

describe("pos's small adapters", () => {
	it("registers its outbox mapper", () => {
		const registered: IntegrationEventMapper[] = [];
		new PosRegistrations({
			register: (mapper: IntegrationEventMapper): void => {
				registered.push(mapper);
			},
		}).onModuleInit();

		expect(registered).toHaveLength(1);
		expect(registered.every((mapper: IntegrationEventMapper): boolean => mapper instanceof PosIntegrationEventsMapper)).toBe(true);
	});

	it("generates distinct sale ids", () => {
		const ids = new UuidPosIdGenerator();

		expect(ids.next()).not.toBe(ids.next());
	});

	it("asks the till-redemption flag at the till's own store", async () => {
		const asked: FlagCheckSubject[] = [];
		const flags: FeatureFlags = {
			isOn: (key, subject): Promise<boolean> => {
				asked.push(subject);
				return Promise.resolve(key === "till-redemption");
			},
		};

		await expect(new FeatureFlagTillRedemptionGate(flags).isOpen({ tenantId: TENANT, locationId: "store-a", terminalId: "TERM-AAAA2222", apiKeyId: "key-1" })).resolves.toBe(
			true,
		);
		expect(asked).toStrictEqual([{ userId: null, tenantId: TENANT, locationId: "store-a" }]);
	});

	it("builds the pos scope on one transaction", () => {
		const events = new TransactionalEventCollector();
		const tierSnapshot: CustomerTierSnapshotPort = { tierOf: () => Promise.resolve("BRONZE") };
		const scope = new PosScopeFactory(new RewardCodeHasher({ [KEY_VERSION]: "key" }), { forTransaction: (): CustomerTierSnapshotPort => tierSnapshot }).create(
			new RecordingPrisma().client,
			events,
		);

		expect(scope.events).toBe(events);
		expect(scope.tierSnapshot).toBe(tierSnapshot);
		expect(scope.terminals).toBeInstanceOf(PrismaTenantTerminalRepository);
	});
});

describe("PrismaRedemptionCustomer", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	it("finds the customer behind a live redemption within the grant's stores, or nobody", async () => {
		prisma.answer("rewardRedemption.findFirst", { id: "redemption-1", userId: "customer-1", redeemedAt: BigInt(NOW), claim: { reward: { title: "Free latte" } } }, null);
		const customers = PRISMA_REDEMPTION_CUSTOMER_FACTORY.forTransaction(prisma.client);

		await expect(customers.findRedemptionCustomer(STORE_A, "redemption-1")).resolves.toStrictEqual({
			redemptionId: "redemption-1",
			customerUserId: "customer-1",
			rewardTitle: "Free latte",
			redeemedAt: NOW,
		});
		await expect(customers.findRedemptionCustomer(ALL_STORES, "redemption-1")).resolves.toBeNull();
		expect(customers).toBeInstanceOf(PrismaRedemptionCustomer);
		expect(prisma.argsOf("rewardRedemption.findFirst")).toMatchObject([
			{ where: { id: "redemption-1", tenantId: TENANT, isDeleted: false, locationId: { in: ["store-a"] } } },
			{ where: { id: "redemption-1", tenantId: TENANT, isDeleted: false } },
		]);
	});
});

describe("the pos list queries", () => {
	it("scopes every list to the grant's stores, or to none for an all-stores grant", () => {
		expect(locationIdInFilter(ALL_STORES)).toBeUndefined();
		expect(buildTerminalListWhere(ALL_STORES)).toStrictEqual({ AND: [{ tenantId: TENANT, isDeleted: false }] });
		expect(buildRedemptionListWhere(ALL_STORES, MerchantRedemptionListQuerySchema.parse({ filter: { redeemedAt: { gte: String(NOW) } } }))).toStrictEqual({
			AND: [{ tenantId: TENANT, isDeleted: false, claim: { isDeleted: false, reward: { isDeleted: false } } }, { redeemedAt: { gte: NOW } }],
		});
	});

	it("filters keys to the live (never revoked) ones", () => {
		expect(buildApiKeyListWhere(ALL_STORES, MerchantApiKeyListQuerySchema.parse({ filter: { revokedAt: { isNull: "true" } } }))).toStrictEqual({
			AND: [{ tenantId: TENANT, isDeleted: false }, { revokedAt: { equals: null } }],
		});
	});

	it("sorts terminals and keys by name, with the id as tie-breaker", () => {
		expect(buildTerminalListOrder(MerchantTerminalListQuerySchema.parse({ sort: "name" })).orderBy).toStrictEqual([{ label: "asc" }, { id: "asc" }]);
		expect(buildApiKeyListOrder(MerchantApiKeyListQuerySchema.parse({ sort: "name" })).orderBy).toStrictEqual([{ name: "asc" }, { id: "asc" }]);
	});
});

describe("the pos read repositories", () => {
	const prisma = new RecordingPrisma();
	const reads = new PrismaReadExecutor(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("lists terminals page after page, and finds one or none", async () => {
		prisma
			.answer("tenantTerminal.findMany", [TERMINAL_ROW], [{ ...TERMINAL_ROW, id: "terminal-2" }])
			.answer("tenantTerminal.count", 2)
			.answer("tenantTerminal.findFirst", TERMINAL_ROW, null);
		const terminals = new PrismaTerminalReadRepository(reads);

		const first = await terminals.list(MEMBER, ALL_STORES, MerchantTerminalListQuerySchema.parse({ limit: "1" }), NOW);
		const next = await terminals.list(MEMBER, ALL_STORES, MerchantTerminalListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }), NOW);

		expect(first.items).toMatchObject([{ id: "terminal-1", name: "Front till", locationName: "Store A" }]);
		expect(next.items).toMatchObject([{ id: "terminal-2" }]);
		await expect(terminals.find(MEMBER, TENANT, "terminal-1", NOW)).resolves.toMatchObject({ id: "terminal-1" });
		await expect(terminals.find(MEMBER, TENANT, "terminal-9", NOW)).resolves.toBeNull();
	});

	it("lists keys page after page, a tenant-wide revoked key having no store name", async () => {
		prisma.answer("tenantApiKey.findMany", [KEY_ROW], [{ ...KEY_ROW, id: "key-2", deletedAt: BigInt(LATER) }]).answer("tenantApiKey.count", 2);
		const keys = new PrismaApiKeyReadRepository(reads);

		const first = await keys.list(MEMBER, ALL_STORES, MerchantApiKeyListQuerySchema.parse({ limit: "1" }));
		const next = await keys.list(MEMBER, ALL_STORES, MerchantApiKeyListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ id: "key-1", locationName: null, revokedAt: NOW, deletedAt: null }]);
		expect(next.items).toMatchObject([{ id: "key-2", deletedAt: LATER }]);
	});

	it("lists redemptions page after page", async () => {
		prisma
			.answer("rewardRedemption.findMany", [REDEMPTION_ROW], [{ ...REDEMPTION_ROW, id: "redemption-2" }])
			.answer("rewardRedemption.count", 2)
			.answer("tenantCustomerBan.findMany", []);
		const redemptions = new PrismaRedemptionReadRepository(reads);

		const first = await redemptions.list(MEMBER, ALL_STORES, MerchantRedemptionListQuerySchema.parse({ limit: "1" }));
		const next = await redemptions.list(MEMBER, ALL_STORES, MerchantRedemptionListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ redemptionId: "redemption-1", customerBanned: false }]);
		expect(next.items).toMatchObject([{ redemptionId: "redemption-2" }]);
	});

	it("reads a terminal's summary in the command's own transaction", async () => {
		prisma.answer("tenantTerminal.findUniqueOrThrow", TERMINAL_ROW);

		await expect(new PrismaTerminalView(prisma.client).getSummary("terminal-1", NOW)).resolves.toMatchObject({ id: "terminal-1", status: "UNPAIRED" });
	});
});

describe("the pos repositories", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	it("knows no lockout for a key without one, or a vanished key", async () => {
		prisma.answer("tenantApiKey.findUnique", { codeLockedUntil: null }, null);
		const lockout = new PrismaCodeLockoutRepository(prisma.client);

		await expect(lockout.lockedUntil("key-1")).resolves.toBeNull();
		await expect(lockout.lockedUntil("key-1")).resolves.toBeNull();
	});

	it("adds a key, and finds a live one in its tenant or by id, revoked or not", async () => {
		prisma.answer("tenantApiKey.findFirst", KEY_ROW, { ...KEY_ROW, revokedAt: null }, null, null);
		const keys = new PrismaTenantApiKeyRepository(prisma.client);

		await keys.add({
			id: "key-1",
			tenantId: TENANT,
			locationId: null,
			name: "Integration",
			keyHash: "hash",
			keyPrefix: "mk_live_abc",
			scope: "INTEGRATION",
			createdByUserId: "member-1",
		});
		const revoked = await keys.findInTenant("key-1", TENANT);
		const live = await keys.findById("key-1");

		expect(revoked).toBeInstanceOf(TenantApiKey);
		expect(live).toBeInstanceOf(TenantApiKey);
		expect(prisma.argsOf("tenantApiKey.create")).toMatchObject([{ data: { id: "key-1", scope: "INTEGRATION" }, select: { id: true } }]);
		expect(prisma.argsOf("tenantApiKey.findFirst")).toMatchObject([
			{ where: { id: "key-1", tenantId: TENANT, isDeleted: false } },
			{ where: { id: "key-1", isDeleted: false } },
		]);
		await expect(keys.findInTenant("key-9", TENANT)).resolves.toBeNull();
		await expect(keys.findById("key-9")).resolves.toBeNull();
	});

	it("loads a paired till without a code, and a legacy code without its issue time", async () => {
		prisma.answer(
			"tenantTerminal.findFirst",
			{ ...TERMINAL_ROW, apiKeyId: "key-1", pairedAt: BigInt(NOW) },
			{ ...TERMINAL_ROW, pairingCodeHash: "hash:code", pairingCodeExpiresAt: BigInt(LATER) },
		);
		const terminals = new PrismaTenantTerminalRepository(prisma.client);

		const paired = await terminals.lockLive("terminal-1", TENANT);
		const legacy = await terminals.lockLive("terminal-1", TENANT);

		expect(paired?.snapshot()).toMatchObject({ pairingCode: null, pairedAt: NOW, apiKeyId: "key-1" });
		expect(legacy?.snapshot().pairingCode).toStrictEqual({ hash: "hash:code", expiresAt: LATER, issuedByUserId: null, issuedAt: null });
	});

	it("rethrows an insert failure that is not the live terminal-id index", async () => {
		prisma.rejectWith("tenantTerminal.create", new Error("connection lost"));
		const terminal = TenantTerminal.register({
			id: "terminal-1",
			tenantId: TENANT,
			locationId: "store-a",
			terminalId: "TERM-AAAA2222",
			name: "Front till",
			createdByUserId: "member-1",
			pairingCode: { hash: "hash:code", expiresAt: LATER, issuedByUserId: "member-1", issuedAt: NOW },
		});

		await expect(new PrismaTenantTerminalRepository(prisma.client).add(terminal)).rejects.toThrow("connection lost");
	});

	it("writes a newly issued code, and a pairing", async () => {
		prisma.answer("tenantTerminal.updateMany", { count: 1 });
		const terminals = new PrismaTenantTerminalRepository(prisma.client);
		const issued = TenantTerminal.rehydrate({
			id: "terminal-1",
			tenantId: TENANT,
			locationId: "store-a",
			terminalId: "TERM-AAAA2222",
			label: null,
			apiKeyId: null,
			pairingCode: null,
			pairedAt: null,
		});
		issued.issuePairingCode({ hash: "hash:new", expiresAt: LATER, issuedByUserId: "member-1", issuedAt: NOW });
		const paired = TenantTerminal.rehydrate(issued.snapshot());
		paired.pairWith("key-2", LATER);

		await terminals.save(issued);
		await terminals.save(paired);

		expect(prisma.argsOf("tenantTerminal.updateMany")).toStrictEqual([
			{
				where: { id: "terminal-1", isDeleted: false },
				data: { pairingCodeHash: "hash:new", pairingCodeExpiresAt: LATER, pairingCodeIssuedByUserId: "member-1", pairingCodeIssuedAt: NOW, updatedAt: NOW },
			},
			{ where: { id: "terminal-1", isDeleted: false }, data: { apiKeyId: "key-2", pairedAt: LATER, updatedAt: LATER } },
		]);
	});
});
