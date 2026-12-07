import type { ReactNode } from "react";

import type { AuthAppMode } from "../edge/restricted-session";
import type { OAuthCallback } from "@kit/api-client/auth";

/** Which app the form is authenticating for — drives endpoint + defaults. */
export type LoginFormMode = AuthAppMode;

/** A one-click demo account shown as a "Try demo accounts:" button. */
export interface DemoAccount {
	/** Display label, e.g. "Admin". */
	readonly label: string;
	readonly email: string;
	readonly password: string;
}

export interface LoginFormProps {
	/** @default mode === "admin" ? "admin@example.com" : "m@example.com" */
	readonly emailPlaceholder?: string;
	/** Prefills the email field (e.g. team invite or onboarding return links). */
	readonly defaultEmail?: string;
	/** @default mode === "admin" ? "/" : "/hello" */
	readonly redirectPath?: string;
	/** One-click demo accounts rendered under the social buttons. */
	readonly demoAccounts?: readonly DemoAccount[];
	readonly footer?: ReactNode;
	/**
	 * Selects the login endpoint (`apiRouter.auth.login` vs `.adminLogin` — the
	 * latter sends `X-Client-Type: admin` for cookie isolation) plus the
	 * per-app defaults above. @default "web"
	 */
	readonly mode?: LoginFormMode;
	/**
	 * Rejects accounts without `hasAdminAccess` after a successful login
	 * (the admin panel's privilege gate). @default mode === "admin"
	 */
	readonly requireAdminAccess?: boolean;
	/**
	 * Where "Forgot password?" leads; `null` hides the link (an app without
	 * a password-reset flow, e.g. merchant). @default APP_LINKS.auth.forgotPassword
	 */
	readonly forgotPasswordHref?: string | null;
	/**
	 * The token of the magic link this page was opened from (`/auth/magic-link?token=`): the form signs in with it on
	 * mount and continues exactly as after a password (second factor, new-device code, redirect).
	 */
	readonly magicLinkToken?: string;
	/**
	 * What a social provider sent back (`/auth/social/callback?state=&code=`): the form finishes it on mount. A sign-in
	 * continues exactly as after a password; a link (started from the security settings) goes to `socialLinkedPath`.
	 */
	readonly socialCallback?: OAuthCallback;
	/** Where a finished social link goes (the account's security settings). @default the sign-in redirect */
	readonly socialLinkedPath?: string;
}
