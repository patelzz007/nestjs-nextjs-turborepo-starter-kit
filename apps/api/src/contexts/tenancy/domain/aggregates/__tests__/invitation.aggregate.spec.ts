import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { CorruptAggregateStateError } from "../../../../../platform/domain/errors/corrupt-aggregate-state.error";
import {
	AlreadyMemberError,
	InvalidLocationsError,
	InviteEmailMismatchError,
	InviteNoLongerPendingError,
	InvitePendingError,
	MerchantInviteExpiredError,
	MerchantInviteUnavailableError,
	OnboardingDocumentsClosedError,
	TeamInviteExpiredError,
} from "../../errors/tenants.errors";
import { ONBOARDING_DOCUMENTS_WINDOW_MS, ONBOARDING_INVITE_TTL_MS, TEAM_INVITE_TTL_MS } from "../../policies/invitation-validity.policy";
import { LocationScope } from "../../value-objects/location-scope.value-object";
import { Invitation, type InvitationState } from "../invitation.aggregate";

const NOW = epochMs(1_790_000_000_000);
const LATER = epochMs(NOW + TEAM_INVITE_TTL_MS + 1);

function state(overrides: Partial<InvitationState> = {}): InvitationState {
	return {
		id: "inv-1",
		tenantId: "tenant-1",
		email: "Ada@Example.com",
		kind: "TEAM_MEMBER",
		status: "PENDING",
		intendedRole: "CASHIER",
		locationScopeType: "SELECTED",
		locationIds: ["loc-1"],
		expiresAt: epochMs(NOW + TEAM_INVITE_TTL_MS),
		acceptedByUserId: null,
		acceptedAt: null,
		documentsSubmittedAt: null,
		...overrides,
	};
}

function teamInvite(): Invitation {
	return Invitation.issueTeamInvite(
		"inv-1",
		"tenant-1",
		"ada@example.com",
		"CASHIER",
		LocationScope.selected(["loc-1"]),
		{ inviteeIsMember: false, activeLocationCount: 1 },
		"hash",
		"owner-1",
		NOW,
	);
}

describe("Invitation", () => {
	it("issues a pending team invite for a week, recording who sent it", () => {
		const invitation = teamInvite();

		expect(invitation.currentStatus).toBe("PENDING");
		expect(invitation.concurrencyToken).toBeNull();
		expect(invitation.expiresAt).toBe(NOW + TEAM_INVITE_TTL_MS);
		expect(invitation.pendingChange).toEqual({ kind: "issued", tenantId: invitation.tenantId, tokenHash: "hash", createdByUserId: "owner-1" });
		expect(invitation.pullEvents()).toEqual([expect.objectContaining({ invitationId: "inv-1", from: null, to: "PENDING" })]);
	});

	it("refuses a team invite for someone already a member, or for stores that are not all active", () => {
		expect(() =>
			Invitation.issueTeamInvite("i", "t", "a@b.c", "CASHIER", LocationScope.allLocations(), { inviteeIsMember: true, activeLocationCount: 0 }, "h", "o", NOW),
		).toThrow(AlreadyMemberError);
		expect(() =>
			Invitation.issueTeamInvite("i", "t", "a@b.c", "CASHIER", LocationScope.selected(["loc-1", "loc-2"]), { inviteeIsMember: false, activeLocationCount: 1 }, "h", "o", NOW),
		).toThrow(InvalidLocationsError);
	});

	it("issues an onboarding invite for every store", () => {
		const invitation = Invitation.issueOnboardingInvite("inv-2", "tenant-1", "owner@shop.com", "OWNER", "hash", "admin-1", NOW);

		expect(invitation.kind).toBe("PLATFORM_ONBOARDING");
		expect(invitation.scope.coversAllLocations).toBe(true);
		expect(invitation.expiresAt).toBe(NOW + ONBOARDING_INVITE_TTL_MS);
	});

	it("rehydrates stored state, all-stores scope included, and refuses state it cannot read", () => {
		const loaded = Invitation.rehydrate(state({ locationScopeType: "ALL_LOCATIONS", locationIds: [] }));
		expect(loaded.scope.coversAllLocations).toBe(true);
		expect(loaded.concurrencyToken).toBe("PENDING");
		expect(Invitation.rehydrate(state()).scope.locationIds).toEqual(["loc-1"]);

		// Regression: the error named every tenancy aggregate "tenant", pointing a corrupt invitation row at the wrong table.
		expect(() => Invitation.rehydrate(state({ kind: "SOMETHING" }))).toThrow("Stored invitation state cannot be loaded.");
		expect(() => Invitation.rehydrate(state({ status: "SOMETHING" }))).toThrow(CorruptAggregateStateError);
		expect(() => Invitation.rehydrate(state({ intendedRole: "SOMETHING" }))).toThrow(CorruptAggregateStateError);
	});

	it("is accepted only by its own email, whatever the case", () => {
		const invitation = Invitation.rehydrate(state());
		expect((): void => {
			invitation.assertAcceptableBy("ada@example.COM");
		}).not.toThrow();
		expect((): void => {
			invitation.assertAcceptableBy("grace@example.com");
		}).toThrow(InviteEmailMismatchError);
	});

	it("checks a team or onboarding invite is still usable", () => {
		const invitation = Invitation.rehydrate(state());
		expect((): void => {
			invitation.assertTeamInviteUsable(NOW);
		}).not.toThrow();
		expect((): void => {
			invitation.assertTeamInviteUsable(LATER);
		}).toThrow(TeamInviteExpiredError);
		expect((): void => {
			invitation.assertOnboardingInviteUsable(LATER);
		}).toThrow(MerchantInviteExpiredError);
	});

	it("is accepted while pending and unexpired, recording who accepted it", () => {
		const invitation = Invitation.rehydrate(state());

		invitation.accept("user-9", NOW);

		expect(invitation.currentStatus).toBe("ACCEPTED");
		expect(invitation.acceptedByUserId).toBe("user-9");
		expect(invitation.pendingChange).toEqual({ kind: "accepted", userId: "user-9", at: NOW });
		expect(invitation.pullEvents()).toEqual([expect.objectContaining({ from: "PENDING", to: "ACCEPTED" })]);
	});

	it("refuses to be accepted once used or lapsed, naming a team invite or an onboarding invite", () => {
		expect((): void => {
			Invitation.rehydrate(state({ status: "REVOKED" })).accept("user-9", NOW);
		}).toThrow(InviteNoLongerPendingError);
		expect((): void => {
			Invitation.rehydrate(state({ kind: "PLATFORM_ONBOARDING" })).accept("user-9", LATER);
		}).toThrow(MerchantInviteUnavailableError);
	});

	it("is revoked only while pending", () => {
		const invitation = Invitation.rehydrate(state());
		invitation.revoke(NOW);
		expect(invitation.currentStatus).toBe("REVOKED");
		expect(invitation.pendingChange).toEqual({ kind: "revoked", at: NOW });
		expect((): void => {
			invitation.revoke(NOW);
		}).toThrow(InviteNoLongerPendingError);
	});

	it("expires only once it has lapsed", () => {
		const invitation = Invitation.rehydrate(state());
		expect(invitation.isLapsed(NOW)).toBe(false);
		expect((): void => {
			invitation.expire(NOW);
		}).toThrow(InvitePendingError);

		invitation.expire(LATER);
		expect(invitation.currentStatus).toBe("EXPIRED");
		expect(invitation.pendingChange).toEqual({ kind: "expired", at: LATER });
		expect(invitation.isLapsed(LATER)).toBe(false);
	});

	it("takes one document submission inside the window after acceptance, then closes", () => {
		const accepted = state({ kind: "PLATFORM_ONBOARDING", status: "ACCEPTED", acceptedByUserId: "user-9", acceptedAt: NOW });
		const invitation = Invitation.rehydrate(accepted);
		expect(invitation.documentsWindowOpen(NOW)).toBe(true);

		invitation.consumeDocumentsWindow(NOW);
		expect(invitation.pendingChange).toEqual({ kind: "documents_submitted", at: NOW, acceptedSince: epochMs(NOW - ONBOARDING_DOCUMENTS_WINDOW_MS) });

		expect((): void => {
			Invitation.rehydrate({ ...accepted, documentsSubmittedAt: NOW }).assertDocumentsWindowOpen(NOW);
		}).toThrow(OnboardingDocumentsClosedError);
	});
});
