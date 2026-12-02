import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { CorruptAggregateStateError } from "../../../../platform/domain/errors/corrupt-aggregate-state.error";
import { CustomerBan } from "../aggregates/customer-ban.aggregate";
import { MerchantVerification } from "../aggregates/merchant-verification.aggregate";
import { SuspensionAppeal } from "../aggregates/suspension-appeal.aggregate";
import { Tenant, type MerchantProfileSeed } from "../aggregates/tenant.aggregate";
import { TenantNotProvisioningError } from "../errors/tenants.errors";
import { TenantLifecycleChanged } from "../events/tenants.events";

const NOW = epochMs(1_792_368_000_000);
const ADMIN = "admin-1";
const PROFILE: MerchantProfileSeed = { category: "Cafe", city: "MELAKA", contactEmail: "owner@example.com" };

describe("Tenant provisioning and onboarding", () => {
	it("provisions a new tenant with its profile, its first lifecycle row and event", () => {
		const tenant = Tenant.provision("tenant-1", "brew", "Brew", PROFILE, ADMIN, "Invited", NOW);

		expect(tenant.concurrencyToken).toBeNull();
		expect(tenant.lifecycleState).toBe("PROVISIONING");
		expect(tenant.provisionedProfile).toStrictEqual(PROFILE);
		expect(tenant.displayName).toBe("Brew");
		expect(tenant.displayNameChanged).toBe(false);
		expect(tenant.pendingTransitions).toStrictEqual([{ from: null, to: "PROVISIONING", actorUserId: ADMIN, reason: "Invited" }]);
		expect(tenant.pullEvents()).toStrictEqual([new TenantLifecycleChanged(NOW, "tenant-1", null, "PROVISIONING")]);
	});

	it("takes the trimmed business name confirmed at onboarding, and activates once onboarding is complete", () => {
		const tenant = Tenant.rehydrate({ id: "tenant-1", slug: "brew", displayName: "Brew", lifecycleState: "PROVISIONING", deletionGraceEndsAt: null });

		tenant.renameAtOnboarding("  Brew & Co  ");
		tenant.activate("owner-1", NOW);

		expect(tenant.concurrencyToken).toBe("PROVISIONING");
		expect(tenant.displayName).toBe("Brew & Co");
		expect(tenant.displayNameChanged).toBe(true);
		expect(tenant.lifecycleState).toBe("ACTIVE");
		expect(tenant.pendingTransitions).toStrictEqual([{ from: "PROVISIONING", to: "ACTIVE", actorUserId: "owner-1", reason: "Onboarding complete" }]);
	});

	it("refuses to activate a tenant that is not provisioning", () => {
		const tenant = Tenant.rehydrate({ id: "tenant-1", slug: "brew", displayName: "Brew", lifecycleState: "ACTIVE", deletionGraceEndsAt: null });

		expect(() => {
			tenant.activate("owner-1", NOW);
		}).toThrow(TenantNotProvisioningError);
	});

	it("refuses a lifecycle state it does not know, naming the tenant", () => {
		expect(() => Tenant.rehydrate({ id: "tenant-9", slug: "x", displayName: "X", lifecycleState: "FROZEN", deletionGraceEndsAt: null })).toThrow(
			new CorruptAggregateStateError("tenant", "tenant-9"),
		);
	});
});

describe("SuspensionAppeal", () => {
	it("refuses a blank appeal", () => {
		expect(() => SuspensionAppeal.submit("appeal-1", "tenant-1", "owner-1", "   ")).toThrow(new CorruptAggregateStateError("suspension_appeal", "appeal-1"));
	});

	it("refuses a stored status it does not know", () => {
		expect(() =>
			SuspensionAppeal.rehydrate({
				id: "appeal-2",
				tenantId: "tenant-1",
				submittedByUserId: "owner-1",
				message: "Please",
				status: "ESCALATED",
				reviewedByUserId: null,
				reviewedAt: null,
				reviewNote: null,
			}),
		).toThrow(new CorruptAggregateStateError("suspension_appeal", "appeal-2"));
	});
});

describe("MerchantVerification onboarding application", () => {
	it("stores the application of a review already pending without recording a status change", () => {
		const verification = MerchantVerification.rehydrate({ tenantId: "tenant-1", kybStatus: "PENDING" });

		verification.applyOnboardingApplication({ legalName: "Brew Sdn Bhd", addressText: "KLCC", contactPhone: "+60123456789", kybFields: {}, category: "cafe" }, NOW);

		expect(verification.currentStatus).toBe("PENDING");
		expect(verification.pullEvents()).toStrictEqual([]);
	});
});

describe("CustomerBan", () => {
	it("knows the tenant whose rewards it bans the customer from", () => {
		const ban = CustomerBan.rehydrate({
			id: "ban-1",
			tenantId: "tenant-1",
			customerUserId: "customer-1",
			sourceRedemptionId: null,
			reason: "Abuse",
			bannedByUserId: ADMIN,
			bannedAt: NOW,
		});

		expect(ban.tenantId).toBe("tenant-1");
	});
});
