// API path templates owned by the `identity` context. Composed into `apiRoutes`
// (`src/api-routes.ts`) with identical keys and values.

import type { RouteTree } from "../../route-tree";

// ── Auth ────────────────────────────────────────────────────────────

/** Path templates composed into `apiRoutes.auth`. */
export const authRoutes = {
	me: "/auth/me",
	/** The signed-in user's own profile — GET reads it, PATCH edits it. */
	profile: "/auth/profile",
	/** The signed-in person's language (5.2). */
	profileLanguage: "/auth/profile/language",
	/** The signed-in user's remembered choices — GET lists them; PUT and DELETE on `/:key` set one or reset it to the default. */
	preferences: "/auth/preferences",
	preference: "/auth/preferences/:key",
	permissions: "/auth/permissions",
	sessionStatus: "/session",
	login: "/auth/login",
	adminLogin: "/auth/login",
	signup: "/auth/signup",
	refresh: "/auth/refresh",
	logout: "/auth/logout",
	logoutAll: "/auth/logout-all",
	/** The caller's device sessions. */
	sessions: "/auth/sessions",
	/** Revoke one of the caller's device sessions (ADR 034). */
	revokeSession: "/auth/sessions/:sessionId/revoke",
	forgotPassword: "/auth/forgot-password",
	resetPassword: "/auth/reset-password",
	resendVerification: "/auth/resend-verification",
	verifyEmail: "/auth/verify-email",
	adminUsers: "/auth/admin/users",
	adminUserDetail: "/auth/admin/users/:userId",
	/** A platform admin bans an account (it can no longer sign in; every session is revoked). */
	adminUserBan: "/auth/admin/users/:userId/ban",
	adminUserUnban: "/auth/admin/users/:userId/unban",
	impersonate: "/auth/impersonate/:userId",
	stopImpersonation: "/auth/stop-impersonation",
	changePassword: "/auth/change-password",
	loginTwoFactor: "/auth/login/2fa",
	loginBackupCode: "/auth/login/backup-code",
	verifyLogin: "/auth/verify-login",
	validateResetToken: "/auth/validate-reset-token",
	twoFactorSetup: "/auth/2fa/setup",
	twoFactorEnable: "/auth/2fa/enable",
	twoFactorRotate: "/auth/2fa/rotate",
	twoFactorBackupCodesRemaining: "/auth/2fa/backup-codes/remaining",
	twoFactorVerifyBackupCode: "/auth/2fa/verify-backup-code",
	/** The signed-in account's passkeys (ADR 080): GET lists them. */
	passkeys: "/auth/passkeys",
	passkeyRegistrationOptions: "/auth/passkeys/registration/options",
	passkeyRegistration: "/auth/passkeys/registration",
	/** The native apps allowed to use this site's passkeys: the web app serves them at `/.well-known/` (public). */
	passkeyAppAssociations: "/auth/passkeys/app-associations",
	/** One of the account's passkeys: PATCH renames it, DELETE removes it (soft delete). */
	passkey: "/auth/passkeys/:passkeyId",
	/** The second step of a password sign-in with a passkey instead of a TOTP code. */
	loginPasskeySecondFactorOptions: "/auth/login/2fa/passkey/options",
	loginPasskeySecondFactor: "/auth/login/2fa/passkey",
	/** A passwordless sign-in with a discoverable passkey. */
	loginPasskeyOptions: "/auth/login/passkey/options",
	loginPasskey: "/auth/login/passkey",
	magicLink: "/auth/magic-link",
	magicLinkRedeem: "/auth/magic-link/redeem",
	magicLinkRedeemCode: "/auth/magic-link/redeem-code",
	/** Social sign-in (@kit/social-sign-in): the providers on offer, starting and completing a sign-in. */
	socialProviders: "/auth/social/providers",
	socialStart: "/auth/social/start",
	/** The one redirect URI registered at every provider (GET, and Apple's form POST): it sends the person back to the app. */
	socialReturn: "/auth/social/return",
	socialComplete: "/auth/social/complete",
	/** Linking a provider to the signed-in account, listing and unlinking them. */
	socialLinkStart: "/auth/social/link/start",
	socialLinkComplete: "/auth/social/link/complete",
	socialIdentities: "/auth/social/identities",
	socialIdentity: "/auth/social/identities/:identityId",
	mfaRecoveryInitiate: "/auth/mfa/recovery",
	mfaRecoveryStatus: "/auth/mfa/recovery/status",
	adminMfaRecoveryReview: "/auth/admin/mfa/recovery/review",
	adminMfaRecoveryRequests: "/auth/admin/mfa/recovery/requests",
} satisfies Record<string, RouteTree>;
