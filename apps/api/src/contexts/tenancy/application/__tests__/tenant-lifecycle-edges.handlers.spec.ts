import { type AdminMerchantDetailResponse, type TenantLifecycleResponse } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { NotFoundError } from "../../../../platform/application/errors/app-error";
import { FakeMerchantAccessPort } from "../../../../platform/application/__tests__/fakes/fake-merchant-access.port";
import { SuspensionAppeal } from "../../domain/aggregates/suspension-appeal.aggregate";
import { TenantAppealPendingError, TenantLifecycleTransitionError } from "../../domain/errors/tenants.errors";
import { BanTenantCommand } from "../commands/ban-tenant/ban-tenant.command";
import { BanTenantHandler } from "../commands/ban-tenant/ban-tenant.handler";
import { DecideKybCommand } from "../commands/decide-kyb/decide-kyb.command";
import { DecideKybHandler } from "../commands/decide-kyb/decide-kyb.handler";
import { LeaveTenantCommand } from "../commands/leave-tenant/leave-tenant.command";
import { LeaveTenantHandler } from "../commands/leave-tenant/leave-tenant.handler";
import { ProposeLocationCommand } from "../commands/propose-location/propose-location.command";
import { ProposeLocationHandler } from "../commands/propose-location/propose-location.handler";
import { ProvisionMerchantFromAdminInviteCommand } from "../commands/provision-merchant-from-admin-invite/provision-merchant-from-admin-invite.command";
import { ProvisionMerchantFromAdminInviteHandler } from "../commands/provision-merchant-from-admin-invite/provision-merchant-from-admin-invite.handler";
import { ProvisionTenantFromPlatformInviteCommand } from "../commands/provision-tenant-from-platform-invite/provision-tenant-from-platform-invite.command";
import { ProvisionTenantFromPlatformInviteHandler } from "../commands/provision-tenant-from-platform-invite/provision-tenant-from-platform-invite.handler";
import { ReactivateTenantCommand } from "../commands/reactivate-tenant/reactivate-tenant.command";
import { ReactivateTenantHandler } from "../commands/reactivate-tenant/reactivate-tenant.handler";
import { ReinstateTenantCommand } from "../commands/reinstate-tenant/reinstate-tenant.command";
import { ReinstateTenantHandler } from "../commands/reinstate-tenant/reinstate-tenant.handler";
import { RejectSuspensionAppealCommand } from "../commands/reject-suspension-appeal/reject-suspension-appeal.command";
import { RejectSuspensionAppealHandler } from "../commands/reject-suspension-appeal/reject-suspension-appeal.handler";
import { SubmitSuspensionAppealCommand } from "../commands/submit-suspension-appeal/submit-suspension-appeal.command";
import { SubmitSuspensionAppealHandler } from "../commands/submit-suspension-appeal/submit-suspension-appeal.handler";
import { SuspendTenantCommand } from "../commands/suspend-tenant/suspend-tenant.command";
import { SuspendTenantHandler } from "../commands/suspend-tenant/suspend-tenant.handler";
import { UnbanTenantCommand } from "../commands/unban-tenant/unban-tenant.command";
import { UnbanTenantHandler } from "../commands/unban-tenant/unban-tenant.handler";
import type { MerchantAdminReadPort } from "../ports/merchant-admin-read.port";
import { TENANT_LIFECYCLE_APPEAL_LIMIT, type TenantLifecycleReadPort } from "../ports/tenant-lifecycle-read.port";
import { MerchantAdminApplicationService } from "../services/merchant-admin.application-service";
import { ADMIN_ID, CLOCK, FakeInviteTokens, FakeTenantDirectory, NOW, OWNER_ID, TENANT_ID, TENANT_SLUG, TenancyStore, userActor } from "./fakes/tenancy-store.fakes";

const LIFECYCLE: TenantLifecycleResponse = { tenantId: TENANT_ID, lifecycleState: "SUSPENDED", deletionGraceEndsAt: null, suspension: null, ban: null, appeals: [] };
const READS: TenantLifecycleReadPort = { findMemberTenantId: () => Promise.resolve(TENANT_ID), findLifecycle: () => Promise.resolve(LIFECYCLE) };
const ALLOW_PROVISIONING = { isProvisioningAllowed: (): boolean => true };

describe("tenant lifecycle commands on a tenant that is gone", () => {
	it("answers an admin's suspend, reinstate, ban, unban and appeal rejection with not found", async () => {
		const admin = userActor(ADMIN_ID);
		const { uow } = new TenancyStore();

		await expect(new SuspendTenantHandler(uow, READS, CLOCK).execute(new SuspendTenantCommand(admin, { tenantId: TENANT_ID, reason: "x" }))).rejects.toBeInstanceOf(
			NotFoundError,
		);
		await expect(new ReinstateTenantHandler(uow, READS, CLOCK).execute(new ReinstateTenantCommand(admin, { tenantId: TENANT_ID, reason: "x" }))).rejects.toBeInstanceOf(
			NotFoundError,
		);
		await expect(new BanTenantHandler(uow, READS, CLOCK).execute(new BanTenantCommand(admin, { tenantId: TENANT_ID, reason: "x" }))).rejects.toBeInstanceOf(NotFoundError);
		await expect(new UnbanTenantHandler(uow, READS, CLOCK).execute(new UnbanTenantCommand(admin, { tenantId: TENANT_ID, reason: "x" }))).rejects.toBeInstanceOf(NotFoundError);
		await expect(
			new RejectSuspensionAppealHandler(uow, READS, CLOCK).execute(new RejectSuspensionAppealCommand(admin, { tenantId: TENANT_ID, appealId: "appeal-x", note: "x" })),
		).rejects.toBeInstanceOf(NotFoundError);
	});

	it("answers the owner's leave and reactivate with not found", async () => {
		const owner = userActor(OWNER_ID);
		const { uow } = new TenancyStore();

		await expect(new LeaveTenantHandler(uow, CLOCK).execute(new LeaveTenantCommand(owner, { tenantSlug: TENANT_SLUG }))).rejects.toBeInstanceOf(NotFoundError);
		await expect(new ReactivateTenantHandler(uow, READS, CLOCK).execute(new ReactivateTenantCommand(owner, { tenantSlug: TENANT_SLUG }))).rejects.toBeInstanceOf(
			NotFoundError,
		);
	});

	it("answers a KYB decision for a tenant with no merchant profile with not found", async () => {
		await expect(
			new DecideKybHandler(new TenancyStore().uow, CLOCK).execute(new DecideKybCommand(userActor(ADMIN_ID), { tenantId: TENANT_ID, kybStatus: "APPROVED" })),
		).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("ReinstateTenantHandler without an appeal", () => {
	it("reinstates a suspended tenant that never appealed, recording no accepted appeal", async () => {
		const store = new TenancyStore();
		store.seedTenant({ lifecycleState: "SUSPENDED" });

		await new ReinstateTenantHandler(store.uow, READS, CLOCK).execute(new ReinstateTenantCommand(userActor(ADMIN_ID), { tenantId: TENANT_ID, reason: "  Reviewed  " }));

		expect(store.tenants.get(TENANT_ID)?.lifecycleState).toBe("ACTIVE");
		expect(store.audit).toMatchObject([{ action: "tenant.reinstated", metadata: { reason: "Reviewed", acceptedAppealId: null } }]);
	});
});

describe("SubmitSuspensionAppealHandler", () => {
	function appeal(store: TenancyStore, message = "  We fixed the chargebacks  "): Promise<TenantLifecycleResponse> {
		return new SubmitSuspensionAppealHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), READS).execute(
			new SubmitSuspensionAppealCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, message }),
		);
	}

	it("files a pending appeal for a suspended tenant, audited, and answers the lifecycle view", async () => {
		const store = new TenancyStore();
		store.seedTenant({ lifecycleState: "SUSPENDED" });

		expect(await appeal(store)).toStrictEqual(LIFECYCLE);
		expect([...store.appeals.values()].map((filed) => [filed.status, filed.message])).toStrictEqual([["PENDING", "We fixed the chargebacks"]]);
		expect(store.audit).toMatchObject([{ action: "tenant.suspension.appealed", metadata: { message: "We fixed the chargebacks" } }]);
	});

	it("refuses a tenant that is gone, one that is not suspended, and a second pending appeal", async () => {
		await expect(appeal(new TenancyStore())).rejects.toBeInstanceOf(NotFoundError);

		const active = new TenancyStore();
		active.seedTenant({ lifecycleState: "ACTIVE" });
		await expect(appeal(active)).rejects.toBeInstanceOf(TenantLifecycleTransitionError);

		const pending = new TenancyStore();
		pending.seedTenant({ lifecycleState: "SUSPENDED" });
		pending.appeals.set("appeal-1", SuspensionAppeal.submit("appeal-1", TENANT_ID, OWNER_ID, "First"));
		await expect(appeal(pending)).rejects.toBeInstanceOf(TenantAppealPendingError);
	});
});

describe("tenant provisioning on a multi-tenant deployment", () => {
	it("provisions a merchant from an admin invite: tenant, onboarding invite, audit row and invite email", async () => {
		const store = new TenancyStore();

		const created = await new ProvisionMerchantFromAdminInviteHandler(store.uow, new FakeInviteTokens(), CLOCK, ALLOW_PROVISIONING).execute(
			new ProvisionMerchantFromAdminInviteCommand(userActor(ADMIN_ID), { email: "owner@kopi.example", businessName: "Kopi Co", city: "MELAKA" }),
		);

		const [tenant] = [...store.tenants.values()];
		expect(tenant).toMatchObject({
			slug: "kopi-co",
			lifecycleState: "PROVISIONING",
			provisionedProfile: { category: null, city: "MELAKA", contactEmail: "owner@kopi.example" },
		});
		expect(created.inviteToken).toBe("raw-1");
		expect(created.inviteId).toMatch(/^invitation-/u);
		expect(store.invitations.get(created.inviteId)).toMatchObject({ kind: "PLATFORM_ONBOARDING", intendedRole: "OWNER" });
		expect(store.audit).toMatchObject([{ action: "tenant.provisioned", metadata: { source: "admin_merchant_invite" } }]);
		expect(store.merchantInviteEmails).toMatchObject([{ to: "owner@kopi.example", businessName: "Kopi Co", rawToken: "raw-1" }]);
	});

	it("provisions a tenant from a platform invite with the slug, category and role it names", async () => {
		const store = new TenancyStore();

		const created = await new ProvisionTenantFromPlatformInviteHandler(store.uow, new FakeInviteTokens(), CLOCK, ALLOW_PROVISIONING).execute(
			new ProvisionTenantFromPlatformInviteCommand(userActor(ADMIN_ID), {
				email: "owner@kopi.example",
				displayName: "Kopi & Co",
				slug: "kopi-co",
				intendedRole: "MANAGER",
				city: "KUALA_LUMPUR",
				category: "Cafe",
			}),
		);

		expect(created.inviteToken).toBe("raw-1");
		expect(store.tenants.get(created.tenantId)).toMatchObject({ slug: "kopi-co", provisionedProfile: { category: "Cafe" } });
		expect(store.audit).toMatchObject([{ action: "tenant.provisioned", metadata: { source: "platform_invite", intendedRole: "MANAGER" } }]);
		expect(store.merchantInviteEmails).toStrictEqual([]);
	});
});

describe("ProposeLocationHandler without a phone", () => {
	it("requests a store with no contact phone", async () => {
		const store = new TenancyStore();
		store.seedTenant();

		const response = await new ProposeLocationHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), CLOCK).execute(
			new ProposeLocationCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, name: "Kopi Bangsar", addressText: "Bangsar" }),
		);

		expect(response.contactPhone).toBeNull();
	});
});

describe("MerchantAdminApplicationService", () => {
	it("answers a merchant's detail, and not found for one that does not exist", async () => {
		const detail: AdminMerchantDetailResponse = {
			id: TENANT_ID,
			businessName: "Brew",
			legalName: null,
			category: "cafe",
			addressText: null,
			city: "KUALA_LUMPUR",
			kybStatus: "PENDING",
			status: "ACTIVE",
			contactEmail: "owner@brew.example",
			contactPhone: null,
			createdAt: NOW,
			updatedAt: NOW,
			isDeleted: false,
			deletedAt: null,
			kybFields: null,
			documents: [],
			locations: [],
			ownerUserId: null,
			ownerEmail: null,
			ownerFullName: null,
			memberCount: 1,
		};
		const reads: MerchantAdminReadPort = {
			listMerchants: () => Promise.reject(new Error("not used")),
			getMerchantDetail: (_actor, tenantId) => Promise.resolve(tenantId === TENANT_ID ? detail : null),
			listLocationRequests: () => Promise.reject(new Error("not used")),
		};
		const service = new MerchantAdminApplicationService(reads);

		expect(await service.getMerchantDetail(userActor(ADMIN_ID), { tenantId: TENANT_ID })).toStrictEqual(detail);
		await expect(service.getMerchantDetail(userActor(ADMIN_ID), { tenantId: "missing" })).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("the lifecycle view", () => {
	it("lists the newest twenty appeals", () => {
		expect(TENANT_LIFECYCLE_APPEAL_LIMIT).toBe(20);
	});
});
