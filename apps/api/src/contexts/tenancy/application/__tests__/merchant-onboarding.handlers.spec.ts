import { epochMs, type MerchantOnboardingCompleteFieldsInput, type TenantInvitationStatus } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { NotFoundError } from "../../../../platform/application/errors/app-error";
import type { AccountProvisioningPort, OnboardingAccountPlan } from "../../../../platform/application/ports/account-provisioning.port";
import { AlreadyMemberError, MerchantInviteExpiredError, MerchantInviteUnavailableError, OnboardingAccountRaceError } from "../../domain/errors/tenants.errors";
import { CompleteMerchantOnboardingCommand } from "../commands/complete-merchant-onboarding/complete-merchant-onboarding.command";
import { CompleteMerchantOnboardingHandler } from "../commands/complete-merchant-onboarding/complete-merchant-onboarding.handler";
import type { KybReadPort, OnboardingInviteView } from "../ports/kyb-read.port";
import { anonymousActor, CLOCK, FakeInviteTokens, NOW, TENANT_ID, TenancyStore, TOKEN_HASH_PREFIX } from "./fakes/tenancy-store.fakes";

const OWNER_EMAIL = "owner@kopi.example";
const RAW_TOKEN = "onboarding-token";

const INPUT: MerchantOnboardingCompleteFieldsInput = {
	token: RAW_TOKEN,
	password: "Str0ng!Passw0rd",
	fullName: "Aisha Rahman",
	category: "cafe",
	legalName: "  Kopi & Co Sdn Bhd  ",
	primaryLocation: { name: "Kopi KLCC", addressText: "  KLCC, Kuala Lumpur  ", contactPhone: " +60123456789 " },
	registrationNo: "202601234567",
	taxId: "C1234567890",
	documentType: "SSM",
	additionalLocations: [
		{ name: "Kopi Bangsar", addressText: "Bangsar" },
		{ name: "Kopi Mont Kiara", addressText: "Mont Kiara", contactPhone: "+60198765432" },
	],
};

/** The onboarding invite the read side finds for the token, as long as it is in one of the asked statuses. */
class FakeKybRead implements KybReadPort {
	public constructor(private readonly invite: OnboardingInviteView | null) {}

	public getProfile(): Promise<null> {
		return Promise.resolve(null);
	}

	public findActiveEvidence(): Promise<null> {
		return Promise.resolve(null);
	}

	public findOnboardingInvite(tokenHash: string, statuses: readonly TenantInvitationStatus[]): Promise<OnboardingInviteView | null> {
		const found = this.invite !== null && tokenHash === `${TOKEN_HASH_PREFIX}${RAW_TOKEN}` && statuses.includes(this.invite.status) ? this.invite : null;
		return Promise.resolve(found);
	}
}

/** Account work outside the transaction: the credential plan it was told to give, and what ran after the commit. */
class FakeAccounts implements AccountProvisioningPort {
	public readonly defaultRoles: string[] = [];
	public readonly verificationEmails: { readonly email: string; readonly clientType: string }[] = [];

	public constructor(private readonly plan: OnboardingAccountPlan) {}

	public hashPassword(password: string): Promise<string> {
		return Promise.resolve(`hashed:${password}`);
	}

	public accountExists(): Promise<boolean> {
		return Promise.resolve(false);
	}

	public checkOnboardingCredentials(): Promise<OnboardingAccountPlan> {
		return Promise.resolve(this.plan);
	}

	public ensureDefaultRole(userId: string): Promise<void> {
		this.defaultRoles.push(userId);
		return Promise.resolve();
	}

	public sendVerificationEmailIfUnverified(email: string, clientType: string): Promise<void> {
		this.verificationEmails.push({ email, clientType });
		return Promise.resolve();
	}
}

interface Onboarding {
	readonly store: TenancyStore;
	readonly accounts: FakeAccounts;
	readonly handler: CompleteMerchantOnboardingHandler;
	readonly inviteId: string;
}

function onboarding(options: { readonly plan?: OnboardingAccountPlan; readonly view?: Partial<OnboardingInviteView> | null; readonly seedInvite?: boolean } = {}): Onboarding {
	const store = new TenancyStore();
	store.seedTenant({ lifecycleState: "PROVISIONING", displayName: "Kopi" });
	store.seedVerification("PENDING");
	const invitation =
		options.seedInvite === false
			? null
			: store.seedInvitation(RAW_TOKEN, { kind: "PLATFORM_ONBOARDING", email: OWNER_EMAIL, intendedRole: "OWNER", expiresAt: epochMs(NOW + 1) });
	const inviteId = invitation?.id ?? "invitation-elsewhere";
	const view: OnboardingInviteView | null =
		options.view === null
			? null
			: {
					id: inviteId,
					email: OWNER_EMAIL,
					status: "PENDING",
					tenantId: TENANT_ID,
					tenantSlug: "kopi",
					businessName: "Kopi & Co",
					city: "KUALA_LUMPUR",
					expiresAt: epochMs(NOW + 1),
					acceptedByUserId: null,
					acceptedAt: null,
					documentsSubmittedAt: null,
					...options.view,
				};
	const accounts = new FakeAccounts(options.plan ?? { kind: "new", passwordHash: "hashed" });
	const handler = new CompleteMerchantOnboardingHandler(store.uow, new FakeKybRead(view), accounts, new FakeInviteTokens(), CLOCK);
	return { store, accounts, handler, inviteId };
}

function complete(handler: CompleteMerchantOnboardingHandler): ReturnType<CompleteMerchantOnboardingHandler["execute"]> {
	return handler.execute(new CompleteMerchantOnboardingCommand(anonymousActor(), INPUT));
}

describe("CompleteMerchantOnboardingHandler", () => {
	it("creates the owner's account, membership, business details, primary and requested stores, then activates the tenant", async () => {
		const { store, accounts, handler, inviteId } = onboarding();

		const response = await complete(handler);

		expect(response).toStrictEqual({ tenantId: TENANT_ID, tenantSlug: "kopi", businessName: "Kopi & Co", role: "OWNER" });
		const [owner] = [...store.accounts.values()];
		expect(owner).toMatchObject({ email: OWNER_EMAIL, fullName: "Aisha Rahman" });
		expect(store.invitations.get(inviteId)?.currentStatus).toBe("ACCEPTED");
		expect([...store.memberships.values()].map((membership) => [membership.userId, membership.role])).toStrictEqual([[owner?.userId, "OWNER"]]);
		expect(store.verifications.get(TENANT_ID)?.pendingApplication).toMatchObject({
			legalName: "Kopi & Co Sdn Bhd",
			addressText: "KLCC, Kuala Lumpur",
			contactPhone: "+60123456789",
			category: "cafe",
		});
		const stores = [...store.locations.values()].map((location) => location.snapshot());
		expect(stores.map((location) => [location.name, location.status, location.isPrimary, location.contactPhone])).toStrictEqual([
			["Kopi KLCC", "ACTIVE", true, "+60123456789"],
			["Kopi Bangsar", "PENDING_APPROVAL", false, null],
			["Kopi Mont Kiara", "PENDING_APPROVAL", false, "+60198765432"],
		]);
		expect(store.tenants.get(TENANT_ID)).toMatchObject({ lifecycleState: "ACTIVE", displayName: "Kopi & Co" });
		expect(store.auditActions()).toStrictEqual([
			"membership.owner_created",
			"tenant.location.primary_finalized",
			"tenant.location.requested",
			"tenant.location.requested",
			"tenant.activated",
			"merchant.onboarding_completed",
		]);
		expect(store.lockedTenants).toStrictEqual([TENANT_ID]);
		expect(accounts.defaultRoles).toStrictEqual([]);
		expect(accounts.verificationEmails).toStrictEqual([{ email: OWNER_EMAIL, clientType: "merchant" }]);
		expect(store.events.pendingCount()).toBeGreaterThan(0);
	});

	it("renames an existing account, keeps a membership a retry already made, completes the stored primary, and grants the default role after commit", async () => {
		const { store, accounts, handler } = onboarding({ plan: { kind: "existing", userId: "user-existing" } });
		store.seedMembership({ userId: "user-existing", role: "OWNER" });
		const primary = store.seedLocation({ isPrimary: true, status: "PENDING_APPROVAL", addressText: null });

		await complete(handler);

		expect(store.renamedAccounts).toStrictEqual([{ userId: "user-existing", fullName: "Aisha Rahman" }]);
		expect(store.memberships.size).toBe(1);
		expect(store.locations.get(primary.id)?.snapshot()).toMatchObject({ status: "ACTIVE", addressText: "KLCC, Kuala Lumpur", reviewedByUserId: "user-existing" });
		expect(store.auditActions()).not.toContain("membership.owner_created");
		expect(accounts.defaultRoles).toStrictEqual(["user-existing"]);
	});

	it("refuses a token that names no pending invite, and an expired invite, before any account work", async () => {
		await expect(complete(onboarding({ view: null }).handler)).rejects.toBeInstanceOf(NotFoundError);

		const expired = onboarding({ view: { expiresAt: NOW } });
		await expect(complete(expired.handler)).rejects.toBeInstanceOf(MerchantInviteExpiredError);
		expect(expired.store.uow.committed).toStrictEqual([]);
	});

	it("rolls back when another completion claimed the invite first", async () => {
		const { store, handler } = onboarding({ seedInvite: false });

		await expect(complete(handler)).rejects.toBeInstanceOf(MerchantInviteUnavailableError);
		expect(store.uow.rolledBack).toHaveLength(1);
		expect(store.accounts.size).toBe(0);
	});

	it("rolls back when the address was registered while onboarding ran", async () => {
		const { store, accounts, handler } = onboarding();
		store.accountCreationRace = true;

		await expect(complete(handler)).rejects.toBeInstanceOf(OnboardingAccountRaceError);
		expect(accounts.verificationEmails).toStrictEqual([]);
	});

	it("rolls back when the tenant lost its merchant profile, or the tenant itself", async () => {
		const noProfile = onboarding();
		noProfile.store.verifications.clear();
		await expect(complete(noProfile.handler)).rejects.toBeInstanceOf(NotFoundError);

		const noTenant = onboarding();
		noTenant.store.tenants.clear();
		await expect(complete(noTenant.handler)).rejects.toBeInstanceOf(NotFoundError);
	});

	it("loses to a concurrent creator of the owner membership", async () => {
		const { store, handler } = onboarding({ plan: { kind: "existing", userId: "user-existing" } });
		store.scope.memberships.existsLive = (): Promise<boolean> => Promise.resolve(false);
		store.seedMembership({ userId: "user-existing", role: "OWNER" });

		await expect(complete(handler)).rejects.toThrow(new AlreadyMemberError("You are already a member of this tenant"));
	});
});
