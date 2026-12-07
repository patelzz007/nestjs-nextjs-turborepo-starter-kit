// Every route of the app, by name — screens never hand-type a path (rules/00, "No magic").

import type { Href } from "expo-router";

export const ROUTES = {
	/** The configuration problem screen (the app cannot reach its API as configured). */
	configError: "/config-error",
	/** This build is too old for the API: update from the store. */
	updateRequired: "/update-required",
	/** The app lock, over a signed-in session. */
	lock: "/lock",
	// In front of the auth wall: the auth folder (app/auth).
	onboarding: "/auth/onboarding",
	signIn: "/auth/sign-in",
	signUp: "/auth/sign-up",
	forgotPassword: "/auth/forgot-password",
	/** Sign in with an emailed code instead of the password (@kit/magic-link). */
	emailLink: "/auth/email-link",
	/** Where a social sign-in provider sends the person back (the deep link `<scheme>://auth/social/callback`). */
	socialCallback: "/auth/social/callback",
	verifyDevice: "/auth/verify-device",
	twoFactor: "/auth/two-factor",
	enrollTwoFactor: "/auth/enroll-two-factor",
	verifyEmail: "/auth/verify-email",
	home: "/",
	analytics: "/analytics",
	search: "/search",
	profile: "/profile",
	/** One commit of a GitHub repository (`?owner=&repository=&sha=`), pushed from the Profile's commit history. */
	githubCommit: "/profile/commit",
	/** The admin's GitHub pull requests (ADR 052), opened from the drawer's GitHub section. */
	pullRequests: "/profile/pull-requests",
	/** One pull request (`?owner=&repository=&number=`). */
	pullRequest: "/profile/pull-request",
	/** A pull request's changed files and diffs (`?owner=&repository=&number=`). */
	pullRequestFiles: "/profile/pull-request-files",
	/** A pull request's commits (`?owner=&repository=&number=`). */
	pullRequestCommits: "/profile/pull-request-commits",
	/** One of a pull request's commits with its diff (`?owner=&repository=&number=&sha=`), read with the admin's own token. */
	pullRequestCommit: "/profile/pull-request-commit",
	/** Linking or removing the admin's own GitHub token. */
	githubAccount: "/profile/github-account",
	/** The platform's servers (ADR 068), opened from the drawer's Operations section. */
	servers: "/settings/servers",
	/** One server's history and spec (`?serverId=`). */
	server: "/settings/server",
	settings: "/settings",
	security: "/settings/security",
	devices: "/settings/devices",
	appearance: "/settings/appearance",
	appLock: "/settings/app-lock",
	/** The app's language (ADR 076): this device's choice, saved on the profile too. */
	language: "/settings/language",
	twoFactorSetup: "/settings/two-factor",
	/**
	 * The UI kit's component showcase (features/showcase): every component, live, with its code and docs — the web
	 * admin's showcase on a phone. `/showcase/<slug>` and `/showcase/<slug>/docs` are its component screens
	 * (features/showcase/showcase-routes.ts). Opened from the drawer's Developer section.
	 */
	showcase: "/showcase",
	/** This phone as a POS till: pair it, then scan and redeem customers' reward QR codes (features/till). */
	till: "/settings/till",
	/** The inbox (ADR 070), opened from the header's bell and from a tapped push. */
	notifications: "/settings/notifications",
	/** What reaches the person, and where; this phone's push registration. */
	notificationSettings: "/settings/notification-settings",
	/** Read a PDF: one the person picks, or `?url=&name=` pushed by another screen (features/pdf-viewer, ADR 056). */
	pdfViewer: "/settings/pdf-viewer",
} satisfies Record<string, Href>;

/** Any one of the app's routes. */
export type AppRoute = (typeof ROUTES)[keyof typeof ROUTES];
