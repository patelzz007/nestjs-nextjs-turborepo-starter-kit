// ============================================
// forms/leave-for-provider.ts - leaving the app for a social provider's sign-in page (@kit/social-sign-in)
// ============================================

/**
 * Leaves this tab for a provider's page (a full navigation: the provider is another site).
 *
 * **How to use:** `leaveForProvider(authorizationUrl)`.
 * **Where to use:** after a social attempt's binding is kept (`useSocialSignIn().start`).
 * **Design:** SRP — the one place the browser navigates away from the app, so tests stand in for it.
 */
export function leaveForProvider(authorizationUrl: string): void {
	window.location.assign(authorizationUrl);
}
