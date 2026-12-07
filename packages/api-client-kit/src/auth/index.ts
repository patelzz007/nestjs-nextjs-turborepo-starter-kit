// ============================================
// @kit/api-client/auth — the browser's half of redirect sign-ins
// ============================================
// Reading the values a sign-in page was opened with (a magic link's token, an OAuth provider's answer), keeping what a
// tab needs while the person is at the provider, and deciding what an OAuth callback means. The calls themselves
// (request a link, complete a sign-in) are the product's router calls; this entry holds what every product would
// otherwise rewrite. Runtime-neutral: storage is a port.
//
// Design: Facade — one entry for the auth helpers; SRP per file (query values, pending attempts, the callback).

export {
	OAUTH_ACCESS_DENIED,
	oauthCallbackFrom,
	oauthCallbackOutcome,
	oauthStateOf,
	type OAuthCallback,
	type OAuthCallbackOutcome,
	type OAuthCallbackOutcomeOptions,
	type OAuthCallbackRefusal,
} from "./oauth-callback";
export { PendingAttemptStore, type KeyValueStorage } from "./pending-attempt-store";
export { singleQueryParam, type QueryParams } from "./query-params";
