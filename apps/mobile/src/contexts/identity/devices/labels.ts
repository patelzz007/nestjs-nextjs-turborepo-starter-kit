// Copy of the "Signed-in devices" screen — the same wording as the web (packages/client SIGNED_IN_DEVICES_LABELS).
// The app and sign-in-method names are not here: both surfaces read the one table in `@workspace/shared`
// (`SESSION_CLIENT_TYPE_LABELS`, `SESSION_SIGN_IN_METHOD_LABELS` — plan item F-04).

export const DEVICES_COPY = {
	title: "Signed-in devices",
	description: "Every browser and phone signed in to your account. Sign out any you don't recognize — it takes effect immediately.",
	loading: "Loading your devices…",
	loadError: "We couldn't load your devices. Check your connection and try again.",
	retry: "Try again",
	empty: "No devices are signed in to your account.",
	loadMore: "Load more devices",
	thisDevice: "This device",
	revoke: "Revoke",
	revokeTitle: (label: string): string => `Sign out “${label}”?`,
	revokeDescription: "The device is signed out on its next request and has to sign in again to use your account.",
	revokeConfirm: "Sign out device",
	revoked: (label: string): string => `${label} has been signed out.`,
	signOutEverywhere: "Sign out everywhere",
	signOutEverywhereTitle: "Sign out of every device?",
	signOutEverywhereDescription: "This signs out every browser and app — including this phone. You'll need to sign in again everywhere.",
	signOutEverywhereFailed: "Your devices are still signed in. Please try again.",
	cancel: "Cancel",
};
