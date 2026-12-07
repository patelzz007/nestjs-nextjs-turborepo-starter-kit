// ============================================
// contexts/identity/schemas/session-labels.ts — how a signed-in session's app and sign-in method read (plan F-04)
// ============================================
// The web/merchant/admin "Signed-in devices" section (`@workspace/client`) and the mobile app's devices screen each
// kept a copy of these two tables. They now live here, beside the enums they label (like `SOCIAL_PROVIDER_NAMES`),
// so a new sign-in method is labelled once and the compiler flags a missing label (the tables are full `Record`s).
//
// Design: a data table per enum (OCP — a new enum value is a new key, enforced by the `Record` type); no behaviour.

import type { AuthClientType } from "./auth";
import type { SessionSignInMethod } from "./device-session";

/**
 * The app a session belongs to, as people name it.
 *
 * **How to use:** `SESSION_CLIENT_TYPE_LABELS[session.clientType]`.
 * **Where to use:** every "signed-in devices" list (web, merchant, admin, mobile) — through each surface's labels
 * object, so a locale can still override it.
 */
export const SESSION_CLIENT_TYPE_LABELS: Readonly<Record<AuthClientType, string>> = Object.freeze({
	web: "Web",
	merchant: "Merchant",
	admin: "Admin",
	mobile: "Mobile app",
});

/** The label for a session stored before client types were recorded. */
export const SESSION_UNKNOWN_CLIENT_TYPE_LABEL = "Unknown app";

/**
 * How a session was signed in to, as people name it: the first factor, then any second factor and the new-device
 * check, joined with " + ".
 *
 * **How to use:** `SESSION_SIGN_IN_METHOD_LABELS[session.signInMethod]`.
 * **Where to use:** the same lists as {@link SESSION_CLIENT_TYPE_LABELS}.
 */
export const SESSION_SIGN_IN_METHOD_LABELS: Readonly<Record<SessionSignInMethod, string>> = Object.freeze({
	PASSWORD: "Password",
	PASSWORD_NEW_DEVICE_CODE: "Password + new-device code",
	PASSWORD_TOTP: "Password + 2FA",
	PASSWORD_TOTP_NEW_DEVICE_CODE: "Password + 2FA + new-device code",
	PASSWORD_BACKUP_CODE: "Password + backup code",
	PASSWORD_BACKUP_CODE_NEW_DEVICE_CODE: "Password + backup code + new-device code",
	PASSWORD_PASSKEY: "Password + passkey",
	PASSWORD_PASSKEY_NEW_DEVICE_CODE: "Password + passkey + new-device code",
	PASSKEY: "Passkey",
	PASSKEY_NEW_DEVICE_CODE: "Passkey + new-device code",
	TEAM_INVITE_REGISTRATION: "Team invitation",
	TEAM_INVITE_REGISTRATION_NEW_DEVICE_CODE: "Team invitation + new-device code",
	MAGIC_LINK: "Email link",
	MAGIC_LINK_NEW_DEVICE_CODE: "Email link + new-device code",
	MAGIC_LINK_TOTP: "Email link + 2FA",
	MAGIC_LINK_TOTP_NEW_DEVICE_CODE: "Email link + 2FA + new-device code",
	MAGIC_LINK_BACKUP_CODE: "Email link + backup code",
	MAGIC_LINK_BACKUP_CODE_NEW_DEVICE_CODE: "Email link + backup code + new-device code",
	MAGIC_LINK_PASSKEY: "Email link + passkey",
	MAGIC_LINK_PASSKEY_NEW_DEVICE_CODE: "Email link + passkey + new-device code",
	SOCIAL: "Linked account",
	SOCIAL_NEW_DEVICE_CODE: "Linked account + new-device code",
	SOCIAL_TOTP: "Linked account + 2FA",
	SOCIAL_TOTP_NEW_DEVICE_CODE: "Linked account + 2FA + new-device code",
	SOCIAL_BACKUP_CODE: "Linked account + backup code",
	SOCIAL_BACKUP_CODE_NEW_DEVICE_CODE: "Linked account + backup code + new-device code",
	SOCIAL_PASSKEY: "Linked account + passkey",
	SOCIAL_PASSKEY_NEW_DEVICE_CODE: "Linked account + passkey + new-device code",
});
