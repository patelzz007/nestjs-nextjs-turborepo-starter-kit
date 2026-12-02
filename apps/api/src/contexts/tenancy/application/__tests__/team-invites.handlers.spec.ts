import { epochMs, type LoginVerificationPendingResponse } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import type { ActorContext } from "../../../../platform/application/actor-context";
import { NotFoundError } from "../../../../platform/application/errors/app-error";
import type { AccountProvisioningPort, OnboardingAccountPlan } from "../../../../platform/application/ports/account-provisioning.port";
import { FakeMerchantAccessPort } from "../../../../platform/application/__tests__/fakes/fake-merchant-access.port";
import type { RegistrationSignIn, RegistrationSignInPort } from "../../../identity/public-api";
import { AlreadyMemberError, InviteAccountExistsError, InviteEmailMismatchError, TeamInviteExpiredError } from "../../domain/errors/tenants.errors";
import { AcceptTeamInviteCommand } from "../commands/accept-team-invite/accept-team-invite.command";
import { AcceptTeamInviteHandler } from "../commands/accept-team-invite/accept-team-invite.handler";
import { InviteMemberCommand, type InviteMemberInput } from "../commands/invite-member/invite-member.command";
import { InviteMemberHandler } from "../commands/invite-member/invite-member.handler";
import { RegisterAndAcceptTeamInviteCommand } from "../commands/register-and-accept-team-invite/register-and-accept-team-invite.command";
import { RegisterAndAcceptTeamInviteHandler } from "../commands/register-and-accept-team-invite/register-and-accept-team-invite.handler";
import { RevokeInviteCommand } from "../commands/revoke-invite/revoke-invite.command";
import { RevokeInviteHandler } from "../commands/revoke-invite/revoke-invite.handler";
import type { TeamInvitePreviewView, TeamReadPort } from "../ports/team-read.port";
import { PreviewTeamInviteQuery } from "../queries/preview-team-invite/preview-team-invite.query";
import { PreviewTeamInviteHandler } from "../queries/preview-team-invite/preview-team-invite.handler";
import {
	anonymousActor,
	CLOCK,
	FakeInviteTokens,
	FakeTenantDirectory,
	MEMBER_ID,
	NOW,
	OWNER_ID,
	TENANT_ID,
	TENANT_SLUG,
	TenancyStore,
	userActor,
} from "./fakes/tenancy-store.fakes";

const INVITEE = "invitee@example.com";
const RAW_TOKEN = "team-invite-token-0001";
const STORE_A = "0199a1b2-0000-7000-8000-00000000a001";
const STORE_B = "0199a1b2-0000-7000-8000-00000000a002";
const DEVICE = {
	device: {
		clientType: "web",
		browserName: null,
		browserVersion: null,
		osName: null,
		osVersion: null,
		deviceType: "DESKTOP",
		deviceModel: null,
		deviceName: null,
		appVersion: null,
	},
	ipAddress: null,
	userAgent: null,
} satisfies RegistrationSignIn["device"];
const SIGNED_IN: LoginVerificationPendingResponse = { requiresVerification: true, verificationId: "verification-1", message: "Check your email" };

function invite(input: Partial<InviteMemberInput> = {}): InviteMemberCommand {
	return new InviteMemberCommand(userActor(OWNER_ID), {
		tenantSlug: TENANT_SLUG,
		email: INVITEE,
		role: "CASHIER",
		locationScopeType: "ALL_LOCATIONS",
		locationIds: [],
		...input,
	});
}

/** A team read port answering only the invite preview (the roster reads are other specs'). */
function teamRead(preview: TeamInvitePreviewView | null): TeamReadPort {
	return {
		listMembers: () => Promise.reject(new Error("not used")),
		listPendingInvites: () => Promise.reject(new Error("not used")),
		findPendingInvitePreview: (): Promise<TeamInvitePreviewView | null> => Promise.resolve(preview),
	};
}

const PREVIEW: TeamInvitePreviewView = {
	email: INVITEE,
	tenant: { slug: TENANT_SLUG, displayName: "Brew" },
	intendedRole: "CASHIER",
	locationScopeType: "SELECTED",
	locations: [{ id: STORE_A, name: "Bukit Bintang" }],
	expiresAt: epochMs(NOW + 1),
};

class FakeAccounts implements AccountProvisioningPort {
	public readonly verificationEmails: string[] = [];

	public constructor(private readonly existing = false) {}

	public hashPassword(password: string): Promise<string> {
		return Promise.resolve(`hashed:${password}`);
	}

	public checkOnboardingCredentials(): Promise<OnboardingAccountPlan> {
		return Promise.reject(new Error("not used"));
	}

	public ensureDefaultRole(): Promise<void> {
		return Promise.resolve();
	}

	public accountExists(): Promise<boolean> {
		return Promise.resolve(this.existing);
	}

	public sendVerificationEmailIfUnverified(email: string): Promise<void> {
		this.verificationEmails.push(email);
		return Promise.resolve();
	}
}

class FakeSignIn implements RegistrationSignInPort {
	public readonly signedIn: { readonly actor: ActorContext; readonly signIn: RegistrationSignIn }[] = [];

	public signInNewAccount(actor: ActorContext, signIn: RegistrationSignIn): Promise<LoginVerificationPendingResponse> {
		this.signedIn.push({ actor, signIn });
		return Promise.resolve(SIGNED_IN);
	}
}

describe("InviteMemberHandler", () => {
	it("invites to every store: the invite, its audit row and the email with the raw token", async () => {
		const store = new TenancyStore();
		store.seedTenant();

		const response = await new InviteMemberHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeInviteTokens(), CLOCK).execute(invite());

		expect(response.message).toBe("Invitation sent");
		expect(store.invitations.get(response.inviteId)).toMatchObject({ email: INVITEE, currentStatus: "PENDING" });
		expect(store.auditActions()).toStrictEqual(["membership.invite_sent"]);
		expect(store.teamInviteEmails).toStrictEqual([
			{ invitationId: response.inviteId, to: INVITEE, tenantName: "Brew", role: "CASHIER", locationSummary: "All locations", rawToken: "raw-1", expiresInDays: 7 },
		]);
	});

	it("names the selected stores, and closes a lapsed invite to the same address first", async () => {
		const store = new TenancyStore();
		const a = store.seedLocation({ id: STORE_A, name: "Bukit Bintang" });
		const b = store.seedLocation({ id: STORE_B, name: "Bangsar" });
		const lapsed = store.seedInvitation("old-token", { email: INVITEE, expiresAt: epochMs(NOW - 1) });

		await new InviteMemberHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeInviteTokens(), CLOCK).execute(
			invite({ locationScopeType: "SELECTED", locationIds: [a.id, b.id] }),
		);

		expect(store.invitations.get(lapsed.id)?.currentStatus).toBe("EXPIRED");
		expect(store.auditActions()).toStrictEqual(["membership.invite_expired", "membership.invite_sent"]);
		expect(store.teamInviteEmails.map((email) => email.locationSummary)).toStrictEqual(["Bangsar, Bukit Bintang"]);
	});

	it("falls back to a generic summary when the selected stores closed while the invite was written", async () => {
		const store = new TenancyStore();
		store.seedLocation({ id: STORE_A });
		store.scope.locations.activeNamesAmong = (): Promise<readonly string[]> => Promise.resolve([]);

		await new InviteMemberHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeInviteTokens(), CLOCK).execute(
			invite({ locationScopeType: "SELECTED", locationIds: [STORE_A] }),
		);

		expect(store.teamInviteEmails.map((email) => email.locationSummary)).toStrictEqual(["Selected locations"]);
	});

	it("refuses to invite someone who is already a member", async () => {
		const store = new TenancyStore();
		const inviteeId = store.seedAccount(INVITEE);
		store.seedMembership({ userId: inviteeId });

		await expect(
			new InviteMemberHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), new FakeInviteTokens(), CLOCK).execute(invite()),
		).rejects.toBeInstanceOf(AlreadyMemberError);
		expect(store.teamInviteEmails).toStrictEqual([]);
	});
});

describe("AcceptTeamInviteHandler", () => {
	function accept(store: TenancyStore, email: string = INVITEE): ReturnType<AcceptTeamInviteHandler["execute"]> {
		return new AcceptTeamInviteHandler(store.uow, new FakeInviteTokens(), CLOCK).execute(new AcceptTeamInviteCommand(userActor(MEMBER_ID), { token: RAW_TOKEN, email }));
	}

	it("grants the membership the invite names, audited, and answers the tenant's slug", async () => {
		const store = new TenancyStore();
		store.seedTenant();
		const pending = store.seedInvitation(RAW_TOKEN, { email: INVITEE, intendedRole: "MANAGER" });

		expect(await accept(store, "Invitee@Example.com")).toStrictEqual({ tenantSlug: TENANT_SLUG, message: "Invitation accepted" });
		expect(store.invitations.get(pending.id)?.currentStatus).toBe("ACCEPTED");
		expect([...store.memberships.values()].map((membership) => [membership.userId, membership.role])).toStrictEqual([[MEMBER_ID, "MANAGER"]]);
		expect(store.audit).toMatchObject([{ action: "membership.invite_accepted", actorUserId: MEMBER_ID, metadata: { role: "MANAGER", locationScopeType: "ALL_LOCATIONS" } }]);
	});

	it("answers one not-found for an unknown token, and refuses an invite meant for another address", async () => {
		await expect(accept(new TenancyStore())).rejects.toBeInstanceOf(NotFoundError);

		const store = new TenancyStore();
		store.seedInvitation(RAW_TOKEN, { email: "someone-else@example.com" });
		await expect(accept(store)).rejects.toBeInstanceOf(InviteEmailMismatchError);
	});

	it("refuses an invite of no tenant, of a tenant that is gone, and a second membership", async () => {
		const tenantless = new TenancyStore();
		tenantless.seedInvitation(RAW_TOKEN, { email: INVITEE, tenantId: null });
		await expect(accept(tenantless)).rejects.toBeInstanceOf(NotFoundError);

		const gone = new TenancyStore();
		gone.seedInvitation(RAW_TOKEN, { email: INVITEE });
		await expect(accept(gone)).rejects.toBeInstanceOf(NotFoundError);

		const member = new TenancyStore();
		member.seedTenant();
		member.seedMembership({ userId: MEMBER_ID });
		member.seedInvitation(RAW_TOKEN, { email: INVITEE });
		await expect(accept(member)).rejects.toThrow(new AlreadyMemberError("You are already a member of this tenant"));
	});
});

describe("RegisterAndAcceptTeamInviteHandler", () => {
	function register(
		store: TenancyStore,
		preview: TeamInvitePreviewView | null,
		accounts: FakeAccounts = new FakeAccounts(),
		signIn: FakeSignIn = new FakeSignIn(),
	): ReturnType<RegisterAndAcceptTeamInviteHandler["execute"]> {
		return new RegisterAndAcceptTeamInviteHandler(store.uow, teamRead(preview), accounts, new FakeInviteTokens(), signIn, CLOCK).execute(
			new RegisterAndAcceptTeamInviteCommand(anonymousActor(), {
				body: { token: RAW_TOKEN, fullName: "New Person", password: "Str0ng!Passw0rd" },
				clientType: "merchant",
				device: DEVICE,
			}),
		);
	}

	it("creates the account, accepts the invite, sends the verify email, and signs the new account in", async () => {
		const store = new TenancyStore();
		store.seedTenant();
		store.seedInvitation(RAW_TOKEN, { email: INVITEE });
		const accounts = new FakeAccounts();
		const signIn = new FakeSignIn();

		expect(await register(store, PREVIEW, accounts, signIn)).toStrictEqual(SIGNED_IN);
		const [created] = [...store.accounts.values()];
		expect(created).toMatchObject({ email: INVITEE, fullName: "New Person" });
		expect([...store.memberships.values()].map((membership) => membership.userId)).toStrictEqual([created?.userId]);
		expect(accounts.verificationEmails).toStrictEqual([INVITEE]);
		expect(signIn.signedIn).toMatchObject([{ signIn: { userId: created?.userId, clientType: "merchant" } }]);
	});

	it("checks the link before hashing anything: unknown, and expired", async () => {
		await expect(register(new TenancyStore(), null)).rejects.toBeInstanceOf(NotFoundError);
		await expect(register(new TenancyStore(), { ...PREVIEW, expiresAt: epochMs(NOW - 1) })).rejects.toBeInstanceOf(TeamInviteExpiredError);
	});

	it("refuses inside the transaction an invite used meanwhile, an invite of no tenant, and an address that has an account", async () => {
		await expect(register(new TenancyStore(), PREVIEW)).rejects.toBeInstanceOf(NotFoundError);

		const tenantless = new TenancyStore();
		tenantless.seedInvitation(RAW_TOKEN, { email: INVITEE, tenantId: null });
		await expect(register(tenantless, PREVIEW)).rejects.toBeInstanceOf(NotFoundError);

		const existing = new TenancyStore();
		existing.seedInvitation(RAW_TOKEN, { email: INVITEE });
		existing.seedAccount(INVITEE);
		await expect(register(existing, PREVIEW)).rejects.toBeInstanceOf(InviteAccountExistsError);

		const raced = new TenancyStore();
		raced.seedInvitation(RAW_TOKEN, { email: INVITEE });
		raced.accountCreationRace = true;
		await expect(register(raced, PREVIEW)).rejects.toBeInstanceOf(InviteAccountExistsError);
	});
});

describe("RevokeInviteHandler", () => {
	it("revokes a pending invite, audited with its address, and answers not found for any other", async () => {
		const store = new TenancyStore();
		const pending = store.seedInvitation(RAW_TOKEN, { email: INVITEE });
		const handler = new RevokeInviteHandler(store.uow, new FakeTenantDirectory(), new FakeMerchantAccessPort(), CLOCK);

		await handler.execute(new RevokeInviteCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, inviteId: pending.id }));

		expect(store.invitations.get(pending.id)?.currentStatus).toBe("REVOKED");
		expect(store.audit).toMatchObject([{ action: "membership.invite_revoked", tenantId: TENANT_ID, metadata: { email: INVITEE } }]);
		await expect(handler.execute(new RevokeInviteCommand(userActor(OWNER_ID), { tenantSlug: TENANT_SLUG, inviteId: pending.id }))).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("PreviewTeamInviteHandler", () => {
	function preview(view: TeamInvitePreviewView | null, accounts: FakeAccounts = new FakeAccounts(true)): ReturnType<PreviewTeamInviteHandler["execute"]> {
		return new PreviewTeamInviteHandler(teamRead(view), accounts, new FakeInviteTokens(), CLOCK).execute(new PreviewTeamInviteQuery(anonymousActor(), { token: RAW_TOKEN }));
	}

	it("shows the tenant, role, stores and whether the address already has an account", async () => {
		expect(await preview(PREVIEW)).toStrictEqual({
			email: INVITEE,
			tenantDisplayName: "Brew",
			tenantSlug: TENANT_SLUG,
			intendedRole: "CASHIER",
			locationScopeType: "SELECTED",
			locationIds: [STORE_A],
			locationLabels: [{ id: STORE_A, name: "Bukit Bintang" }],
			expiresAt: PREVIEW.expiresAt,
			hasExistingAccount: true,
		});
	});

	it("refuses an unknown link, an expired one, and one whose tenant is gone", async () => {
		await expect(preview(null)).rejects.toBeInstanceOf(NotFoundError);
		await expect(preview({ ...PREVIEW, expiresAt: epochMs(NOW - 1) })).rejects.toBeInstanceOf(TeamInviteExpiredError);
		await expect(preview({ ...PREVIEW, tenant: null })).rejects.toBeInstanceOf(NotFoundError);
	});
});
