import type { FileCategory } from "@workspace/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildProviders, declaredProviders, type BuiltModuleProviders } from "../../../../../../e2e/support/module-providers";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { InTransactionEventRegistry } from "../../../../../platform/application/events/in-transaction-event-registry";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import { FileCategoryAccessRegistry, FileReferenceGuardRegistry, type FileCategoryAccessRule } from "../../../../files/public-api";
import { TENANTS_SCOPE_FACTORY } from "../../../application/ports/tenants.tokens";
import { TenantsModule } from "../../../tenants.module";
import { TenantsFileRegistrations } from "../tenants-file-registrations";
import type { TenantsScopeFactory } from "../tenants-scope.factory";
import { createTenantsTransactionalPorts } from "../tenants-transactional-ports";

const TENANT = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

describe("TenantsScopeFactory", () => {
	let built: BuiltModuleProviders;

	beforeAll(async () => {
		built = await buildProviders(declaredProviders(TenantsModule));
	});

	afterAll(async () => {
		await built.moduleRef.close();
	});

	it("binds every tenants repository and port to the unit-of-work transaction", () => {
		const prisma = new RecordingPrisma();
		const events = new TransactionalEventCollector();

		const scope = built.moduleRef.get<TenantsScopeFactory>(TENANTS_SCOPE_FACTORY).create(prisma.client, events);

		expect(Object.keys(scope)).toEqual([
			"tenants",
			"merchantVerifications",
			"locations",
			"memberships",
			"invitations",
			"accessRequests",
			"appeals",
			"kybFiles",
			"accounts",
			"locationClosure",
			"redemptionCustomers",
			"customerBans",
			"audit",
			"emails",
			"events",
		]);
		expect(scope.events).toBe(events);
	});
});

describe("tenants transactional ports", () => {
	const prisma = new RecordingPrisma();
	const ports = createTenantsTransactionalPorts(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("knows whether a live tenant exists and has an active owner", async () => {
		prisma.answer("tenant.count", 1, 0).answer("membership.count", 1, 0);

		await expect(ports.existence.exists(TENANT)).resolves.toBe(true);
		await expect(ports.existence.exists(TENANT)).resolves.toBe(false);
		await expect(ports.existence.isActiveOwner(TENANT, USER)).resolves.toBe(true);
		await expect(ports.existence.isActiveOwner(TENANT, USER)).resolves.toBe(false);
		expect(prisma.argsOf("membership.count")).toMatchObject([{ where: { tenantId: TENANT, userId: USER, role: "OWNER", user: { isActive: true, isDeleted: false } } }, {}]);
	});

	it("knows whether the tenant operates", async () => {
		prisma.answer("tenant.findUnique", { lifecycleState: "ACTIVE", isDeleted: false }, { lifecycleState: "SUSPENDED", isDeleted: false }, null);

		await expect(ports.customerStanding.tenantOperates(TENANT)).resolves.toBe(true);
		await expect(ports.customerStanding.tenantOperates(TENANT)).resolves.toBe(false);
		await expect(ports.customerStanding.tenantOperates(TENANT)).resolves.toBe(false);
	});

	it("reads the banned customers among the given ones, once each", async () => {
		await expect(ports.customerStanding.bannedCustomers(TENANT, [])).resolves.toEqual(new Set());
		expect(prisma.operations()).toEqual([]);
		prisma.answer("tenantCustomerBan.findMany", [{ customerUserId: USER }]);

		await expect(ports.customerStanding.bannedCustomers(TENANT, [USER, USER, OTHER])).resolves.toEqual(new Set([USER]));
		expect(prisma.argsOf("tenantCustomerBan.findMany")).toEqual([
			{ where: { tenantId: TENANT, customerUserId: { in: [USER, OTHER] }, liftedAt: null, isDeleted: false }, select: { customerUserId: true } },
		]);
	});

	it("reads a review notice's tenant facts", async () => {
		prisma.answer("tenant.findFirst", { slug: "brew", memberships: [{ userId: USER }] }, null);

		await expect(ports.reviewNotices.reviewNoticeFacts(TENANT)).resolves.toEqual({ slug: "brew", ownerUserIds: [USER] });
		await expect(ports.reviewNotices.reviewNoticeFacts(TENANT)).resolves.toBeNull();
	});
});

describe("TenantsFileRegistrations", () => {
	function ruleFor(categories: readonly FileCategory[]): FileCategoryAccessRule {
		return { categories, assertCanUpload: (): Promise<void> => Promise.resolve(), assertCanAct: (): Promise<void> => Promise.resolve() };
	}

	it("registers the tenant file rules, the KYB retention guard and the three file-event handlers", () => {
		const access = new FileCategoryAccessRegistry();
		const guards = new FileReferenceGuardRegistry();
		const handlers = new InTransactionEventRegistry();
		const registerRule = vi.spyOn(access, "register");
		const registerGuard = vi.spyOn(guards, "register");

		new TenantsFileRegistrations(access, guards, handlers, { ruleFor }).onModuleInit();

		expect(registerRule.mock.calls.map(([rule]) => rule.categories)).toEqual([["STORE_LOGO", "STORE_BANNER"], ["MERCHANT_KYB"]]);
		expect(registerGuard).toHaveBeenCalledOnce();
		expect(handlers.snapshot()).toHaveLength(3);
	});
});
