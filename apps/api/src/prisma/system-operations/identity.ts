import { runtime, tables, type SystemOperationGroup } from "./definition";

/** The identity context's RLS-bypassing operations: sign-in, sessions, accounts, MFA, impersonation and their cleanups (A-11). */
export const IDENTITY_SYSTEM_OPERATIONS = {
	"auth.profile.update": runtime(
		"A user edits their OWN profile (optimistic-lock conditional update scoped to their id), with the request's audit row in the bypass-only audit table, in one transaction",
		tables("User", "UserAvatar", "StoredFile", "FileVariant", "AuditLog"),
	),
	"auth.account.lookup": runtime("Read an account by email or id, including the check that an email is already registered", tables("User")),
	"auth.admin_users.read": runtime("Read the platform admin user list and one account's security fields after the USER permission check", tables("User")),
	"auth.admin_users.unlock": runtime("Clear a locked account's failed-attempt counter for a platform administrator", tables("User")),
	"auth.admin_users.ban": runtime(
		"A platform admin bans an account (deactivate + ban columns, compare-and-set on tokenVersion) and revokes every device session, after the DELETE USER check",
		tables("User", "RefreshToken", "OutboxEvent"),
	),
	"auth.admin_users.unban": runtime("A platform admin lifts an account's ban (compare-and-set on the ban), after the DELETE USER check", tables("User")),
	"auth.principal.lookup": runtime(
		"Read an account, its roles, grants, location roles, and recently revoked sessions, or whether an impersonation session is still live",
		tables(
			"User",
			"UserRole",
			"Role",
			"RolePermission",
			"Permission",
			"UserPermission",
			"Membership",
			"MembershipLocationScope",
			"Location",
			"Tenant",
			"RefreshToken",
			"ImpersonationSession",
		),
	),
	"auth.merchant_portal.lookup": runtime(
		"Read whether a signing-in account belongs to a merchant tenant or has a pending team invite",
		tables("Membership", "Tenant", "TenantMerchantProfile", "TenantInvitation"),
	),
	"auth.login.record_failure": runtime("Count a failed password sign-in and, on lockout, request the account-locked email", tables("User", "EmailLog", "OutboxEvent")),
	"auth.login.clear_lockout": runtime("Clear a successful password sign-in's failed-attempt counter", tables("User")),
	"auth.login.open_challenge": runtime(
		"Open the two-factor challenge for a password that matched, and read whether the account has a passkey it may use instead of a code",
		tables("TwoFactorLoginChallenge", "WebAuthnCredential"),
	),
	"auth.login.request_device_code": runtime("Read the account and request the new-device login code email", tables("User", "EmailLog", "OutboxEvent")),
	"auth.login.complete_mfa": runtime(
		"Consume a passed second factor, record the TOTP step, used backup code or passkey use (its single-use WebAuthn challenge and signature counter), clear the lockout, and stamp MFA assurance",
		tables("User", "TwoFactorLoginChallenge", "TwoFactorPendingSetup", "BackupCode", "WebAuthnCredential", "WebAuthnChallenge"),
	),
	"auth.login.record_mfa_failure": runtime(
		"Count a wrong authenticator code and, once the challenge is exhausted, count the failed sign-in and request the lockout email",
		tables("User", "TwoFactorLoginChallenge", "EmailLog", "OutboxEvent"),
	),
	"auth.login.passkey_options": runtime(
		"Read an open two-factor login challenge and the account's live passkeys, and store the single-use WebAuthn challenge of a passkey second factor (ADR 080)",
		tables("TwoFactorLoginChallenge", "WebAuthnCredential", "WebAuthnChallenge"),
	),
	"auth.passkey.sign_in_options": runtime(
		"Store the single-use WebAuthn challenge of a passwordless sign-in, which names no account yet (ADR 080)",
		tables("WebAuthnChallenge"),
	),
	"auth.passkey.sign_in": runtime(
		"A passwordless sign-in (ADR 080): consume its WebAuthn challenge, find the passkey by credential id before any account is known, record its use (compare-and-set on the signature counter), clear the lockout and stamp MFA assurance",
		tables("WebAuthnChallenge", "WebAuthnCredential", "User"),
	),
	"auth.session.issue": runtime("Lock the account, record MFA assurance when required, and store the new session while sweeping expired ones", tables("User", "RefreshToken")),
	"auth.password_reset.request": runtime(
		"Expire older reset links, store a new one, and request the reset email when the account can reset its password",
		tables("User", "PasswordResetToken", "EmailLog", "OutboxEvent"),
	),
	"auth.password_reset.lookup": runtime("Read an unused, unexpired password-reset link by its digest", tables("PasswordResetToken")),
	"auth.magic_link.request": runtime(
		"Expire the account's open magic links, store a new one, and request the sign-in email when the account can sign in",
		tables("User", "MagicLinkToken", "EmailLog", "OutboxEvent"),
	),
	"auth.magic_link.redeem": runtime(
		"Sign in with a magic link or its code: consume the link by compare-and-set on usedAt IS NULL and read the account; a wrong code counts against the link",
		tables("User", "MagicLinkToken"),
	),
	"auth.social.start": runtime("Store a started social sign-in or link (its state and binding digests, PKCE verifier, nonce and return URL)", tables("SocialSignInAttempt")),
	"auth.social.return": runtime("Read a started social sign-in by its state digest to send the person back to the app that started it", tables("SocialSignInAttempt")),
	"auth.social.complete": runtime(
		"Complete a social sign-in or link: consume the attempt by compare-and-set on usedAt IS NULL, find or link the identity, and read the account",
		tables("User", "SocialSignInAttempt", "SocialIdentity"),
	),
	"auth.password_reset.complete": runtime(
		"Consume the reset link, replace the password, record it in the history, sign out every session, and request the password-changed email",
		tables("User", "PasswordResetToken", "PasswordHistory", "RefreshToken", "EmailLog", "OutboxEvent"),
	),
	"auth.signup.register": runtime(
		"Create the account, its first referral code and default role, request the verification email, and attach an accepted signup referral",
		tables("User", "SignupReferralCode", "SignupReferral", "Role", "UserRole", "UserPermission", "PermissionAuditLog", "EmailLog", "OutboxEvent"),
	),
	"auth.email_verification.send": runtime("Read an unverified account and request its verification email", tables("User", "EmailLog", "OutboxEvent")),
	"auth.email_verification.confirm": runtime("Mark an account's email verified", tables("User")),
	"auth.impersonation.start": runtime(
		"Lock the administrator, open one impersonation session with its start audit row, and record the impersonation event",
		tables("User", "ImpersonationSession", "ImpersonationAuditLog", "OutboxEvent"),
	),
	"auth.impersonation.stop": runtime(
		"Read the administrator and their live device session, end the impersonation with its stop audit row, and record the impersonation event",
		tables("User", "RefreshToken", "ImpersonationSession", "ImpersonationAuditLog", "OutboxEvent"),
	),
	"auth.signup_referrals.validate_code": runtime("Read a signup referral code and its owner's account state before signup accepts it", tables("User", "SignupReferralCode")),
	"auth.signup_referrals.list_referees": runtime(
		"Read referee display names for the authenticated referrer's signup-referral list (`users` RLS is self-only); only after the caller is bound to their own referrer id",
		tables("User", "SignupReferral"),
	),
	"auth.signup_referrals.admin_summary": runtime(
		"Read referral status and the referrer's name for a page of accounts on the admin user list",
		tables("User", "SignupReferral"),
	),
	"auth.signup_referrals.notify_success": runtime(
		"Claim a successful signup referral's owed notification and write it to the referrer's in-app inbox with the referee's current name — after the POS checkout that stamped it, or from the hourly retry pass (ADR 035)",
		tables("SignupReferral", "User", "RewardNotification"),
	),
	"auth.mfa_recovery.list": runtime("Read the platform admin MFA recovery queue, including each requester's name and email", tables("MfaRecoveryRequest", "User")),
	"auth.mfa_recovery.request": runtime(
		"A user opens an MFA recovery request, with its audit row in the bypass-only platform audit table",
		tables("User", "MfaRecoveryRequest", "MfaRecoveryAuditLog", "EmailLog", "OutboxEvent"),
	),
	"auth.mfa_recovery.review": runtime(
		"A SuperAdmin (never the requester) approves or denies a pending MFA recovery request, with its audit row in the bypass-only platform audit table",
		tables("MfaRecoveryRequest", "MfaRecoveryAuditLog", "User", "EmailLog", "OutboxEvent"),
	),
	"auth.superadmin.bootstrap": runtime(
		"CLI only (admin:bootstrap-superadmin): create the platform's FIRST SuperAdmin — the no-active-SuperAdmin check, the user, the SuperAdmin role assignment and both audit rows in one transaction under an advisory lock",
		tables("User", "Role", "UserRole", "UserPermission", "SignupReferralCode", "PermissionAuditLog"),
	),
	"auth.membership.lookup": runtime(
		"Resolve a tenant from its slug, a previous slug, or its id, and verify the caller's membership and location",
		tables("Membership", "MembershipLocationScope", "Tenant", "TenantSlugHistory", "Location"),
	),
	"auth.api_key.lookup": runtime(
		"Authenticate a merchant API key, confirm its terminal and the tenant's operating state, and record last use",
		tables("TenantApiKey", "TenantTerminal", "Tenant", "TenantMerchantProfile"),
	),
	"identity.flag_facts.read": runtime(
		"Feature flag rules that read a person's email domain: the email of the one person a bundle or check is for, nothing else (ADR 087)",
		tables("User"),
	),
	"maintenance.password_reset_token_cleanup": runtime("Cron: delete expired password reset tokens", tables("PasswordResetToken")),
	"maintenance.magic_link_cleanup": runtime("Cron: soft-delete magic links a week after use or an hour past expiry, one set-based update", tables("MagicLinkToken")),
	"maintenance.social_sign_in_cleanup": runtime("Cron: soft-delete social sign-in attempts a day after use or expiry, one set-based update", tables("SocialSignInAttempt")),
	"maintenance.web_authn_challenge_cleanup": runtime(
		"Cron: soft-delete WebAuthn ceremony challenges an hour past their five-minute expiry (ADR 080), one set-based update",
		tables("WebAuthnChallenge"),
	),
	"maintenance.mfa_recovery_unlock": runtime(
		"Cron: apply due MFA recovery unlocks: clear the second factor, retire the backup codes and remove the account's passkeys (ADR 080)",
		tables("MfaRecoveryRequest", "MfaRecoveryAuditLog", "User", "BackupCode", "TwoFactorPendingSetup", "WebAuthnCredential", "EmailLog", "OutboxEvent"),
	),
	"maintenance.signup_referral_codes": runtime(
		"Cron: issue the first signup referral code to every non-deleted user without one, and a successor after a code expires, each under that user's row lock, with a system audit row (ADR 035)",
		tables("User", "SignupReferralCode", "RewardAuditLog"),
	),
} satisfies SystemOperationGroup;
