import type { DomainErrorCode } from "../../../../platform/domain/errors/error-codes";
import { DomainError } from "../../../../platform/domain/errors/domain-error";
import { domainError } from "../../../../platform/domain/errors/domain-error-factory";

// Design (plan item A-10): an error with a fixed code and message is one line, `class X extends domainError(code,
// message) {}` (Factory Method — each is still its own named class). Errors that take arguments stay hand-written.

/**
 * Error codes clients branch on for team membership, invitations and access
 * requests. The values are the stable wire codes.
 */
export const TENANT_MEMBERSHIP_ERROR_CODES = {
	alreadyMember: "TENANT_ALREADY_MEMBER",
	accessRequestPending: "TENANT_ACCESS_REQUEST_PENDING",
	accessRequestAlreadyReviewed: "TENANT_ACCESS_REQUEST_ALREADY_REVIEWED",
	invitePending: "TENANT_INVITE_PENDING",
	inviteNoLongerPending: "TENANT_INVITE_NO_LONGER_PENDING",
	inviteEmailMismatch: "TENANT_INVITE_EMAIL_MISMATCH",
	accountExists: "TENANT_INVITE_ACCOUNT_EXISTS",
	scopeEscalation: "TENANT_SCOPE_ESCALATION",
	invalidLocations: "TENANT_LOCATIONS_INVALID",
} satisfies Readonly<Record<string, DomainErrorCode>>;

// ── Access requests and memberships ──────────────────────────────────────────

/** The access request was already approved or rejected. */
export class AccessRequestAlreadyReviewedError extends domainError("TENANT_ACCESS_REQUEST_ALREADY_REVIEWED", "This access request has already been reviewed") {}

/** The person already has an access request waiting. */
export class AccessRequestPendingError extends domainError("TENANT_ACCESS_REQUEST_PENDING", "Access request already pending") {}

/** The person is already a member. The message names who (the caller, the requester, the invitee). */
export class AlreadyMemberError extends DomainError {
	public readonly code: DomainErrorCode = "TENANT_ALREADY_MEMBER";

	public constructor(message: string) {
		super(message);
	}
}

/** A grant wider than the granter's own store scope. */
export class ScopeEscalationError extends domainError("TENANT_SCOPE_ESCALATION", "You can only grant access to stores within your own location scope") {}

/** A selected store that is unknown or not yet approved. */
export class InvalidLocationsError extends domainError("TENANT_LOCATIONS_INVALID", "One or more selected stores are invalid or not yet approved") {}

/** Removing the owner from a store. */
export class OwnerProtectedError extends domainError("TENANT_OWNER_PROTECTED", "The tenant owner cannot be removed from a store") {}

/** Removing one store from a member who covers every store. */
export class MemberCoversAllStoresError extends domainError(
	"TENANT_MEMBER_COVERS_ALL_STORES",
	"This member has access to every store; narrow their access to selected stores first",
) {}

/** Removing a member's last store without `allowNoLocations`. */
export class MemberLastStoreError extends domainError("TENANT_MEMBER_LAST_STORE", "This is the member's last store; set allowNoLocations to remove them from it anyway") {}

/** A store outside the caller's location scope. */
export class StoreOutOfScopeError extends domainError("TENANT_STORE_OUT_OF_SCOPE", "This store is outside your location scope") {}

/** A membership display-name change attempted during impersonation. */
export class MembershipUpdateDuringImpersonationError extends domainError(
	"TENANT_MEMBERSHIP_UPDATE_DURING_IMPERSONATION",
	"A membership's display name cannot be changed during impersonation.",
) {}

// ── Invitations ──────────────────────────────────────────────────────────────

/** The email already has a pending invitation. */
export class InvitePendingError extends domainError("TENANT_INVITE_PENDING", "A pending invitation already exists for this email") {}

/** The invitation was used, revoked or expired. */
export class InviteNoLongerPendingError extends domainError(
	"TENANT_INVITE_NO_LONGER_PENDING",
	"This invitation is no longer valid — it was already used, revoked, or has expired",
) {}

/** Accepting while signed in as another email. */
export class InviteEmailMismatchError extends domainError("TENANT_INVITE_EMAIL_MISMATCH", "Sign in with the invited email address to accept this invitation") {}

/** Registering through an invite for an email that already has an account. */
export class InviteAccountExistsError extends domainError("TENANT_INVITE_ACCOUNT_EXISTS", "An account already exists for this email. Sign in to accept the invitation.") {}

/** A team invitation past its expiry (the wire code stays the generic `BAD_REQUEST` clients already see). */
export class TeamInviteExpiredError extends domainError("BAD_REQUEST", "Invitation has expired") {}

/** A merchant invite past its expiry. */
export class MerchantInviteExpiredError extends domainError("MERCHANT_INVITE_EXPIRED", "This merchant invite has expired") {}

/** A merchant invite already used or expired. */
export class MerchantInviteUnavailableError extends domainError("MERCHANT_INVITE_UNAVAILABLE", "This merchant invite has already been used or has expired") {}

/**
 * Another request registered the onboarding address while this onboarding ran: the onboarding was
 * rolled back. Retrying finds that account and verifies its password (409, safe to retry).
 */
export class OnboardingAccountRaceError extends domainError("CONFLICT", "This email address was registered while onboarding ran. Try again.") {}

/** Documents sent through an onboarding link that is no longer open for them. */
export class OnboardingDocumentsClosedError extends domainError(
	"MERCHANT_ONBOARDING_DOCUMENTS_CLOSED",
	"This onboarding link can no longer be used for documents — sign in and submit verification documents from the merchant dashboard",
) {}

// ── Tenants ────────────────────────────────────────────────────────────

/** Activating a tenant that is not provisioning. */
export class TenantNotProvisioningError extends domainError("TENANT_NOT_PROVISIONING", "Only a tenant in provisioning can be activated") {}

/** The slug belongs to another tenant. */
export class TenantSlugTakenError extends domainError("TENANT_SLUG_TAKEN", "A tenant with this slug already exists") {}

/** This deployment serves one tenant (single-tenant mode), so no invite may create another. */
export class TenantProvisioningDisabledError extends domainError("TENANT_PROVISIONING_DISABLED", "This deployment serves a single tenant: new merchants cannot be invited") {}

// ── Locations ────────────────────────────────────────────────────────────────

/** A location status change lost to a concurrent change, or was never valid from the current status. */
export class LocationStatusConflictError extends DomainError {
	public readonly code: DomainErrorCode = "TENANT_LOCATION_STATUS_CONFLICT";

	public constructor(message: string) {
		super(message);
	}
}

/** Closing the primary store. */
export class PrimaryLocationCloseRefusedError extends domainError("TENANT_LOCATION_PRIMARY_CANNOT_CLOSE", "The primary store cannot be closed") {}

/** Too many store requests waiting for review (the wire code stays the generic `BAD_REQUEST`). */
export class LocationRequestQuotaExceededError extends domainError("BAD_REQUEST", "Too many store requests are already pending review") {}

// ── Merchant verification (KYB) ──────────────────────────────────────────────

/** The merchant resubmitted an approved review (the wire code stays the generic `BAD_REQUEST`). */
export class KybAlreadyApprovedError extends domainError("BAD_REQUEST", "Business verification is already approved") {}

/** The review is final for this submission path; the evidence may no longer be replaced. */
export class KybReviewClosedError extends DomainError {
	public readonly code: DomainErrorCode = "KYB_REVIEW_CLOSED";

	public constructor(status: string) {
		super(`Business verification is already ${status.toLowerCase()}`);
	}
}

/** A KYB document that fails its checks. */
export class KybDocumentInvalidError extends domainError("KYB_DOCUMENT_INVALID", "Invalid KYB document") {}

/** A KYB document whose upload did not finish. */
export class KybDocumentIncompleteError extends domainError("KYB_DOCUMENT_INCOMPLETE", "KYB document upload is incomplete") {}

/** A KYB document the file pipeline rejected (failed or quarantined). */
export class KybDocumentRejectedError extends DomainError {
	public readonly code: DomainErrorCode = "KYB_DOCUMENT_REJECTED";

	public constructor(fileStatus: string) {
		super(`KYB document is ${fileStatus.toLowerCase()} and cannot be submitted`);
	}
}

/** A review decision the KYB state machine does not allow from the current status. */
export class KybTransitionNotAllowedError extends DomainError {
	public readonly code: DomainErrorCode = "KYB_TRANSITION_NOT_ALLOWED";

	public constructor(tenantId: string, from: string, to: string) {
		super("That business verification decision is not allowed from the current review status.", { tenantId, from, to });
	}
}

/** A rejection or action request without a reason. */
export class KybDecisionReasonRequiredError extends DomainError {
	public readonly code: DomainErrorCode = "KYB_DECISION_REASON_REQUIRED";

	public constructor(to: string) {
		super("A reason is required when rejecting or requesting action", { to });
	}
}

/** An ordinary route was called while the tenant is provisioning or pending deletion. */
export class TenantRouteNotActiveError extends domainError("TENANT_NOT_ACTIVE", "This tenant is not active") {}

/** An ordinary route was called while the tenant is suspended. */
export class TenantSuspendedError extends domainError("TENANT_SUSPENDED", "This tenant is suspended") {}

/** An ordinary route was called while the tenant is banned. */
export class TenantBannedError extends domainError("TENANT_BANNED", "This tenant is banned") {}

/** The tenant is not in a state this lifecycle change starts from (e.g. reinstating a tenant that is not suspended). */
export class TenantLifecycleTransitionError extends DomainError {
	public readonly code: DomainErrorCode = "TENANT_LIFECYCLE_TRANSITION_NOT_ALLOWED";

	public constructor(message: string) {
		super(message);
	}
}

/** The owner asked to reactivate a tenant whose deletion grace period is over. */
export class TenantDeletionGraceOverError extends domainError("TENANT_DELETION_GRACE_OVER", "The deletion grace period is over; the tenant can no longer be reactivated") {}

/** Only the tenant's owner may do this (reactivate the tenant). */
export class TenantOwnerRequiredError extends domainError("TENANT_OWNER_REQUIRED", "Only the tenant owner can do this") {}

/** The owner cannot leave their own tenant. */
export class TenantOwnerCannotLeaveError extends domainError("TENANT_OWNER_CANNOT_LEAVE", "The tenant owner cannot leave the tenant") {}

/** The tenant already has an appeal waiting for review. */
export class TenantAppealPendingError extends domainError("TENANT_APPEAL_PENDING", "An appeal is already waiting for review") {}

/** The appeal was already reviewed (accepted or rejected). */
export class TenantAppealNotPendingError extends domainError("TENANT_APPEAL_NOT_PENDING", "This appeal was already reviewed") {}

/** A membership is suspended or still pending, and this route is not leave-tenant. */
export class MembershipInactiveError extends domainError("MEMBERSHIP_INACTIVE", "Your membership in this tenant is not active") {}

// ── Persistence integrity ────────────────────────────────────────────────────

/** The customer behind that redemption is already banned by this tenant (one active ban per customer). */
export class TenantCustomerAlreadyBannedError extends domainError("TENANT_CUSTOMER_ALREADY_BANNED", "This customer is already banned") {}

/** No active ban with that id in this tenant (lifted already, or another tenant's). */
export class TenantCustomerBanNotFoundError extends domainError("TENANT_CUSTOMER_BAN_NOT_FOUND", "Customer ban not found") {}

/** No redemption with that id at the caller's stores of this tenant (another tenant's is answered alike). */
export class TenantRedemptionNotFoundError extends domainError("TENANT_REDEMPTION_NOT_FOUND", "Redemption not found") {}
