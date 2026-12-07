import { DomainError } from "../../../../platform/domain/errors/domain-error";
import { domainError } from "../../../../platform/domain/errors/domain-error-factory";
import type { DomainErrorCode } from "../../../../platform/domain/errors/error-codes";

// Every identity error keeps the exact code and message the API answered before the DDD
// migration, and carries no details, so the ADR 016 envelope a client sees is unchanged.
// The HTTP status of each code lives in `domain-error-status.map.ts`.
//
// Design (plan item A-10): an error with a fixed code and message is one line, `class X extends domainError(code,
// message) {}` (Factory Method — each is still its own named class, so `instanceof`, `name`, code and message are
// unchanged). Errors that take arguments stay hand-written `DomainError` subclasses.

/** The identity error codes, re-exported by `public-api.ts` for the HTTP status map. */
export const IDENTITY_ERROR_CODES = {
	invalidCredentials: "INVALID_CREDENTIALS",
	merchantAccessRequired: "MERCHANT_ACCESS_REQUIRED",
	badRequest: "BAD_REQUEST",
	unauthorized: "UNAUTHORIZED",
	forbidden: "FORBIDDEN",
	notFound: "NOT_FOUND",
	validation: "VALIDATION_ERROR",
	rateLimited: "RATE_LIMITED",
	mfaRecoverySelfReview: "MFA_RECOVERY_SELF_REVIEW",
	mfaRecoveryReviewerNotEligible: "MFA_RECOVERY_REVIEWER_NOT_ELIGIBLE",
	userNotFound: "USER_NOT_FOUND",
	accountInactive: "ACCOUNT_IS_INACTIVE",
	accountDeleted: "ACCOUNT_DELETED",
	refreshTokenInvalid: "REFRESH_TOKEN_INVALID",
	refreshTokenRevoked: "REFRESH_TOKEN_REVOKED",
	refreshTokenSuperseded: "REFRESH_TOKEN_SUPERSEDED",
	tokenTheftDetected: "TOKEN_THEFT_DETECTED",
	sessionNotFound: "SESSION_NOT_FOUND",
	sessionRevokeDuringImpersonation: "SESSION_REVOKE_DURING_IMPERSONATION",
	impersonationAlreadyActive: "IMPERSONATION_ALREADY_ACTIVE",
	impersonatorNotEligible: "IMPERSONATOR_NOT_ELIGIBLE",
	impersonationSessionInvalid: "IMPERSONATION_SESSION_INVALID",
	mfaStepUpRequired: "MFA_STEP_UP_REQUIRED",
	alreadyImpersonating: "ALREADY_IMPERSONATING",
	profileUpdateDuringImpersonation: "PROFILE_UPDATE_DURING_IMPERSONATION",
	superAdminAlreadyExists: "SUPERADMIN_ALREADY_EXISTS",
	bootstrapEmailTaken: "BOOTSTRAP_EMAIL_TAKEN",
	superAdminRoleMissing: "SUPERADMIN_ROLE_MISSING",
	corruptState: "CORRUPT_AGGREGATE_STATE",
	conflict: "CONFLICT",
	emailTaken: "EMAIL_TAKEN",
	banSelf: "USER_BAN_SELF",
	banSuperAdmin: "USER_BAN_SUPERADMIN",
	alreadyBanned: "USER_ALREADY_BANNED",
	notBanned: "USER_NOT_BANNED",
} satisfies Readonly<Record<string, DomainErrorCode>>;

const CODES = IDENTITY_ERROR_CODES;

/** The client-safe text of the password-history refusal (also asserted by the seed and tests). */
export const PASSWORD_REUSED_MESSAGE = "Password cannot be one of your last 5 passwords";

/** The one answer to every failed credential check: never tells which part was wrong. */
export const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password";

/** Client-safe reason sent with `PROFILE_UPDATE_DURING_IMPERSONATION`. */
export const PROFILE_UPDATE_DURING_IMPERSONATION_MESSAGE = "A profile cannot be changed during impersonation. Stop impersonating to edit your own profile.";

/** Client-safe reason sent with `SESSION_REVOKE_DURING_IMPERSONATION`. */
export const SESSION_REVOKE_DURING_IMPERSONATION_MESSAGE = "Devices cannot be signed out during impersonation. Stop impersonating first.";

/** The client-safe text of the breached-password refusal. */
export const PASSWORD_BREACHED_MESSAGE = "This password has appeared in a data breach, so it isn't safe to use. Choose a different one.";

/** Client-safe reason sent with a passkey change attempted during impersonation. */
export const PASSKEY_CHANGE_DURING_IMPERSONATION_MESSAGE = "Passkeys cannot be added, renamed or removed during impersonation. Stop impersonating first.";

// ── Accounts and credentials ────────────────────────────────────────────────

/** An address the shared email contract rejects (the HTTP layer validates first; this guards the domain). */
export class InvalidEmailAddressError extends domainError(CODES.validation, "Invalid email address") {}

/** A password the shared strength contract rejects. */
export class WeakPasswordError extends domainError(CODES.validation, "The password does not meet the password policy") {}

/** A failed sign-in: unknown email, wrong password, inactive, deleted or locked account. Indistinguishable on purpose. */
export class InvalidCredentialsError extends domainError(CODES.invalidCredentials, INVALID_CREDENTIALS_MESSAGE) {}

/** Merchant portal sign-in by an account with no merchant membership, no pending team invite and no merchant-management grant. */
export class MerchantAccessRequiredError extends domainError(CODES.merchantAccessRequired, "Merchant access required. This account is not linked to a merchant tenant.") {}

/** The new password appears in a known data breach (Have I Been Pwned's range API). */
export class PasswordBreachedError extends domainError(CODES.badRequest, PASSWORD_BREACHED_MESSAGE) {}

/** The new password is one of the account's last {@link PASSWORD_REUSED_MESSAGE five}. */
export class PasswordReusedError extends domainError(CODES.badRequest, PASSWORD_REUSED_MESSAGE) {}

/** Change-password with a wrong current password. */
export class CurrentPasswordIncorrectError extends domainError(CODES.unauthorized, "Current password is incorrect") {}

/** The signed-in account of a credential change no longer exists. */
export class CredentialAccountMissingError extends domainError(CODES.unauthorized, "User not found") {}

/** A reset token that is unknown, already used, expired or does not match its digest. */
export class PasswordResetTokenInvalidError extends domainError(CODES.unauthorized, "Invalid or expired reset token") {}

/**
 * A magic link (or its code) that is unknown, used, expired or spent by wrong codes — one answer for all of them,
 * and for an email with no account, so the redemption reveals nothing about which accounts exist.
 */
export class MagicLinkInvalidError extends domainError(CODES.unauthorized, "This sign-in link or code is invalid or has expired") {}

/**
 * A social sign-in that cannot be completed: an unknown, used or expired attempt, a page that did not start it, a
 * provider that refused the code or sent a token that does not verify, or an account that may not sign in — one answer
 * for all of them.
 */
export class SocialSignInInvalidError extends domainError(CODES.unauthorized, "This sign-in could not be completed. Please start again.") {}

/**
 * The provider account is linked to no account here, and the linking rule (both emails verified) does not allow an
 * automatic link: the person signs in another way and links the provider from their security settings.
 */
export class SocialIdentityNotLinkedError extends DomainError {
	public readonly code: DomainErrorCode = CODES.unauthorized;

	public constructor(providerName: string) {
		super(`No account is linked to this ${providerName} sign-in. Sign in another way, then link ${providerName} in your security settings.`);
	}
}

/** Linking a provider account that is already linked (to this account or another one). */
export class SocialIdentityAlreadyLinkedError extends DomainError {
	public readonly code: DomainErrorCode = CODES.conflict;

	public constructor(providerName: string) {
		super(`This ${providerName} account is already linked to an account.`);
	}
}

/** Unlinking an identity the account does not have (another account's id reads the same). */
export class SocialIdentityNotFoundError extends domainError(CODES.notFound, "Linked sign-in not found") {}

/** A phone asked to be sent back somewhere that is not its callback deep link on an allowed app scheme. */
export class SocialReturnUrlInvalidError extends domainError(CODES.badRequest, "The app's return address is not allowed.") {}

/** Social sign-in changes during impersonation: an administrator never links or unlinks the user's sign-in methods. */
export class SocialLinkDuringImpersonationError extends domainError(
	CODES.forbidden,
	"Sign-in methods cannot be linked or unlinked during impersonation. Stop impersonating first.",
) {}

/** The sign-in provider could not be reached, timed out, or failed on its side: try again later. */
export class SocialProviderUnreachableError extends DomainError {
	public readonly code: DomainErrorCode = "SOCIAL_PROVIDER_UNREACHABLE";

	public constructor(providerName: string) {
		super(`${providerName} could not be reached. Please try again in a moment.`);
	}
}

/** A provider this deployment has not configured (a stale page, or a hand-made request). */
export class SocialProviderUnavailableError extends DomainError {
	public readonly code: DomainErrorCode = CODES.notFound;

	public constructor(providerName: string) {
		super(`Sign-in with ${providerName} is not available.`);
	}
}

/** Merchant onboarding with an existing account whose password does not match. */
export class InvalidOnboardingPasswordError extends domainError(CODES.badRequest, "Invalid password for this email address") {}

/** The account addressed by id (or by a verified email token) does not exist. */
export class AccountNotFoundError extends domainError(CODES.notFound, "User not found") {}

/** An admin tried to ban their own account. */
export class CannotBanSelfError extends domainError(CODES.banSelf, "You cannot ban your own account") {}

/** A platform operator's account (`isSuperAdmin`) cannot be banned through the API. */
export class CannotBanSuperAdminError extends domainError(CODES.banSuperAdmin, "A SuperAdmin account cannot be banned") {}

/** The account is already banned. */
export class AccountAlreadyBannedError extends domainError(CODES.alreadyBanned, "This account is already banned") {}

/** Unban of an account that is not banned. */
export class AccountNotBannedError extends domainError(CODES.notBanned, "This account is not banned") {}

/** A concurrent verification of the same address committed first (internal: the use case answers "already verified"). */
export class EmailAlreadyVerifiedError extends domainError(CODES.conflict, "Email already verified") {}

/** A concurrent signup took the address between the availability check and the insert (internal: signup answers the generic response). */
export class EmailAlreadyRegisteredError extends domainError(CODES.emailTaken, "An account with that email already exists") {}

// ── Two-factor authentication ───────────────────────────────────────────────

/** Enrollment started while 2FA is already on. */
export class TwoFactorAlreadyEnabledError extends domainError(CODES.badRequest, "Two-factor authentication is already enabled") {}

/** Enrollment confirmed without a live pending setup. */
export class TwoFactorSetupExpiredError extends domainError(CODES.badRequest, "2FA setup expired or not initiated") {}

/** A change that needs 2FA on (disable, rotate, backup codes) while it is off. */
export class TwoFactorNotEnabledError extends domainError(CODES.badRequest, "Two-factor authentication is not enabled") {}

/** The TOTP code presented to confirm an enrollment or a rotation is wrong (or replays a used step). */
export class InvalidTotpTokenError extends domainError(CODES.unauthorized, "Invalid 2FA token") {}

/** 2FA rotation with a wrong account password. */
export class InvalidRotationPasswordError extends domainError(CODES.unauthorized, "Invalid password") {}

/** A backup code that matches no unused code of the account, or lost a race to consume it. */
export class BackupCodeRejectedError extends domainError(CODES.unauthorized, "Invalid or used backup code") {}

/** A 2FA login step for an account without 2FA. */
export class TwoFactorNotEnabledForLoginError extends domainError(CODES.unauthorized, "Two-factor authentication is not enabled for this account") {}

/** The account says 2FA is on but the encrypted secret columns are incomplete. */
export class TwoFactorNotConfiguredError extends domainError(CODES.unauthorized, "Two-factor authentication is not configured for this account") {}

/** The TOTP code presented to complete a login is wrong, or its time step was already used (replay, D13). */
export class InvalidTwoFactorCodeError extends domainError(CODES.unauthorized, "Invalid 2FA code") {}

/** The login challenge was consumed — by a concurrent completion too (D13). */
export class MfaChallengeAlreadyUsedError extends domainError(CODES.unauthorized, "MFA challenge has already been used") {}

/** The login challenge is past its lifetime. */
export class MfaChallengeExpiredError extends domainError(CODES.unauthorized, "MFA challenge expired — sign in again") {}

/** The login challenge spent its attempts. */
export class MfaChallengeAttemptsExhaustedError extends domainError(CODES.unauthorized, "Too many MFA attempts — sign in again") {}

/** The challenge named by a (validly signed) reference no longer exists. */
export class MfaChallengeNotFoundError extends domainError(CODES.unauthorized, "Invalid or expired MFA challenge") {}

/** A challenge reference of another purpose than the step completing it. */
export class MfaChallengePurposeMismatchError extends domainError(CODES.unauthorized, "Invalid MFA challenge") {}

// ── Passkeys (WebAuthn, ADR 080) ────────────────────────────────────────────

/** No live passkey with that id belongs to the caller (any other account's id answers the same 404). */
export class PasskeyNotFoundError extends domainError(CODES.notFound, "Passkey not found") {}

/** The credential is already registered (to this or another account): a credential id is never reused. */
export class PasskeyAlreadyRegisteredError extends domainError(CODES.conflict, "This passkey is already registered") {}

/** The account already holds the most passkeys it may (`MAX_PASSKEYS_PER_ACCOUNT`). */
export class PasskeyLimitReachedError extends DomainError {
	public readonly code: DomainErrorCode = CODES.badRequest;

	public constructor(limit: number) {
		super(`An account can hold at most ${String(limit)} passkeys. Remove one before adding another.`);
	}
}

/** A passkey name that is empty or too long once trimmed (the boundary already refuses it; the aggregate re-checks). */
export class PasskeyNameInvalidError extends domainError(CODES.validation, "Give the passkey a name of at most 64 characters") {}

/** Adding a passkey re-checks the password; this one is wrong. */
export class PasskeyPasswordIncorrectError extends domainError(CODES.unauthorized, "Invalid password") {}

/**
 * The browser's response failed verification: a wrong origin or RP ID, a bad signature, no user
 * verification, an unknown or removed credential, or a signature counter that went backwards (a possibly
 * cloned authenticator). One message for all of them: the caller learns nothing about which check failed.
 */
export class PasskeyVerificationFailedError extends domainError(CODES.unauthorized, "The passkey could not be verified") {}

/** The ceremony's challenge is unknown, expired, already used, or was issued for another purpose or account. */
export class PasskeyChallengeInvalidError extends domainError(CODES.unauthorized, "Passkey request expired — try again") {}

/** The password sign-in names an account without a passkey, so there is nothing to ask the browser for. */
export class NoPasskeyRegisteredError extends domainError(CODES.badRequest, "No passkey is registered for this account") {}

/** An impersonating administrator may never add or remove a sign-in credential of the user (account takeover). */
export class PasskeyChangeDuringImpersonationError extends domainError(CODES.forbidden, PASSKEY_CHANGE_DURING_IMPERSONATION_MESSAGE) {}

// ── New-device login verification ───────────────────────────────────────────

/** The new-device verification session is unknown or past its lifetime. */
export class LoginVerificationExpiredError extends domainError(CODES.badRequest, "Verification session expired or invalid") {}

/** The new-device code was guessed too often. */
export class LoginVerificationAttemptsExceededError extends domainError(CODES.rateLimited, "Too many verification attempts") {}

/** The new-device code is wrong. */
export class InvalidLoginVerificationCodeError extends domainError(CODES.unauthorized, "Invalid verification code") {}

/** The account a verification challenge was being created for vanished. */
export class LoginVerificationSessionInvalidError extends domainError(CODES.unauthorized, "Invalid verification session") {}

// ── MFA recovery ────────────────────────────────────────────────────────────

/** Recovery asked for an account without 2FA. */
export class MfaRecoveryRequiresTwoFactorError extends domainError(CODES.badRequest, "Two-factor authentication is not enabled on this account") {}

/** The account already has a recovery request open. */
export class MfaRecoveryAlreadyOpenError extends domainError(CODES.badRequest, "An MFA recovery request is already in progress") {}

/** No recovery request with that id. */
export class MfaRecoveryNotFoundError extends domainError(CODES.notFound, "MFA recovery request not found") {}

/** The request is no longer PENDING — including a concurrent review that won the compare-and-set. */
export class MfaRecoveryNotPendingError extends domainError(CODES.badRequest, "Only pending MFA recovery requests can be reviewed") {}

/** A super administrator reviewing their own request (four-eyes rule). */
export class MfaRecoverySelfReviewError extends domainError(
	CODES.mfaRecoverySelfReview,
	"You cannot review your own MFA recovery request — another super administrator must review it",
) {}

/** The reviewer is not an active super administrator. */
export class MfaRecoveryReviewerNotEligibleError extends domainError(
	CODES.mfaRecoveryReviewerNotEligible,
	"Only an active super administrator can review MFA recovery requests",
) {}

// ── Device sessions ─────────────────────────────────────────────────────────

/** A refresh for an account that no longer exists. */
export class RefreshAccountMissingError extends domainError(CODES.userNotFound, "User account no longer exists. Please log in again.") {}

/** The account is deactivated. */
export class AccountInactiveError extends domainError(CODES.accountInactive, "Account is inactive. Please contact support.") {}

/** The account is soft-deleted. */
export class AccountDeletedError extends domainError(CODES.accountDeleted, "Account has been deleted. Please contact support.") {}

/** The refresh token names no session of its subject, or the session can no longer be verified. */
export class RefreshTokenInvalidError extends DomainError {
	public readonly code: DomainErrorCode = CODES.refreshTokenInvalid;

	public constructor(message = "Invalid refresh token") {
		super(message);
	}
}

/** The refresh token is past its lifetime. */
export class RefreshTokenExpiredError extends domainError(CODES.unauthorized, "Refresh token has expired") {}

/** The refresh token's session was revoked. */
export class RefreshTokenRevokedError extends domainError(CODES.refreshTokenRevoked, "Refresh token has been revoked. Please log in again.") {}

/** A benign concurrent refresh: the presented token is the immediate predecessor, inside the grace window. */
export class RefreshTokenSupersededError extends domainError(CODES.refreshTokenSuperseded, "Refresh token was already rotated. Please retry with the latest session.") {}

/** A rotated refresh token was replayed: every session of the account was revoked. */
export class TokenTheftDetectedError extends domainError(CODES.tokenTheftDetected, "Suspicious activity detected. All sessions have been revoked. Please log in again.") {}

/** No device session with that id belongs to the caller (never 403: the id of someone else's session is not confirmed). */
export class DeviceSessionNotFoundError extends domainError(CODES.sessionNotFound, "Session not found.") {}

/** An impersonation session tried to sign out one of the impersonated user's devices. */
export class SessionRevokeDuringImpersonationError extends domainError(CODES.sessionRevokeDuringImpersonation, SESSION_REVOKE_DURING_IMPERSONATION_MESSAGE) {}

// ── Impersonation ───────────────────────────────────────────────────────────

/** Only super administrators may impersonate. */
export class ImpersonatorNotSuperAdminError extends domainError(CODES.forbidden, "Only super administrators can impersonate users") {}

/** An administrator naming their own account. */
export class CannotImpersonateSelfError extends domainError(CODES.badRequest, "Cannot impersonate yourself") {}

/** The target account does not exist. */
export class ImpersonationTargetNotFoundError extends domainError(CODES.notFound, "Target user not found") {}

/** The target account is inactive or deleted. */
export class ImpersonationTargetInactiveError extends domainError(CODES.badRequest, "Cannot impersonate an inactive or deleted user") {}

/** The target is another super administrator. */
export class ImpersonationTargetSuperAdminError extends domainError(CODES.forbidden, "Cannot impersonate another super administrator") {}

/** The target belongs to a tenant for which the administrator has no approved support grant. */
export class ImpersonationGrantRequiredError extends domainError(
	CODES.forbidden,
	"Impersonating a tenant member requires an approved support grant for each of their tenants",
) {}

/** D36: the administrator already has a live impersonation session; stop it before starting another. */
export class ImpersonationAlreadyActiveError extends domainError(
	CODES.impersonationAlreadyActive,
	"An impersonation session is already active for this administrator; stop it before starting another",
) {}

/** The request is itself an impersonation session. */
export class AlreadyImpersonatingError extends domainError(CODES.alreadyImpersonating, "Already impersonating; stop the current session first") {}

/** Impersonation needs an MFA proof younger than the step-up window. */
export class MfaStepUpRequiredError extends domainError(CODES.mfaStepUpRequired, "Fresh MFA verification required before impersonation.") {}

/** Stopping impersonation finds no original administrator account. */
export class ImpersonatorAccountNotFoundError extends domainError(CODES.notFound, "Original administrator account not found") {}

/** The original administrator account can no longer be signed back in to. */
export class ImpersonatorNotEligibleError extends domainError(CODES.impersonatorNotEligible, "The original administrator account can no longer be restored") {}

/** The impersonation session is unknown, of another pair, expired or already ended. */
export class ImpersonationSessionInvalidError extends domainError(CODES.impersonationSessionInvalid, "Impersonation session has ended or is no longer valid") {}

// ── Own profile ─────────────────────────────────────────────────────────────

/** A profile edit attempted during impersonation. */
export class ProfileUpdateDuringImpersonationError extends domainError(CODES.profileUpdateDuringImpersonation, PROFILE_UPDATE_DURING_IMPERSONATION_MESSAGE) {}

/** The signed-in user's own profile is gone (the account was soft-deleted). */
export class ProfileNotFoundError extends DomainError {
	public readonly code: DomainErrorCode = CODES.notFound;

	public constructor(userId: string) {
		// The id is the caller's own, so echoing it back is safe (same envelope as `ResourceNotFoundError`).
		super("The requested resource was not found.", { resourceId: userId });
	}
}

// ── SuperAdmin bootstrap (CLI) ──────────────────────────────────────────────

/** An active, non-deleted SuperAdmin already exists: the bootstrap is one-time and refuses. */
export class SuperAdminAlreadyExistsError extends domainError(
	CODES.superAdminAlreadyExists,
	"An active SuperAdmin already exists, so this one-time command refuses to run. Manage SuperAdmins from the admin panel (Roles) instead.",
) {}

/** The email already belongs to an account — the bootstrap creates an account, it never promotes one. */
export class BootstrapEmailTakenError extends domainError(
	CODES.bootstrapEmailTaken,
	"An account with that email already exists. The bootstrap creates a new account and never promotes an existing one; use a different email.",
) {}

/** The platform role catalog is not loaded, so the SuperAdmin role cannot be assigned. */
export class SuperAdminRoleMissingError extends DomainError {
	public readonly code: DomainErrorCode = CODES.superAdminRoleMissing;

	public constructor(roleName: string) {
		super(
			`The platform role "${roleName}" does not exist. Load the reference data first with "pnpm --filter @workspace/api db:sync-reference-data" (idempotent, creates no users or demo data), then re-run.`,
		);
	}
}

// ── Integrity ───────────────────────────────────────────────────────────────

/** The preference key does not accept the value (the shared `USER_PREFERENCE_REGISTRY`). */
export class PreferenceValueInvalidError extends DomainError {
	public readonly code: DomainErrorCode = "VALIDATION_ERROR";

	public constructor(key: string) {
		super(`That value is not one ${key} accepts.`, { field: "value", key });
	}
}
