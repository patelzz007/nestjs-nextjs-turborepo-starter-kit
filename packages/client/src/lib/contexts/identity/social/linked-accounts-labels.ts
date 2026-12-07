// ============================================
// social/linked-accounts-labels.ts - the words of the linked-accounts section (@kit/social-sign-in)
// ============================================

import { SOCIAL_PROVIDER_NAMES, type SocialProvider } from "@workspace/shared";

export const LINKED_ACCOUNTS_LABELS = {
	title: "Linked accounts",
	description: "Sign in with an account you already have elsewhere. Linking one never replaces your password.",
	listLabel: "Your linked accounts",
	loading: "Loading your linked accounts…",
	empty: "No linked accounts yet.",
	linkTitle: "Link an account",
	linkDescription: "You will sign in at the provider, then come back here.",
	linked: "Linked",
	lastSignIn: "Last sign-in",
	neverSignedIn: "Not used to sign in yet",
	unlink: "Unlink",
	unlinkNamed: (provider: SocialProvider): string => `Unlink ${SOCIAL_PROVIDER_NAMES[provider]}`,
	unlinkTitle: (provider: SocialProvider): string => `Unlink ${SOCIAL_PROVIDER_NAMES[provider]}?`,
	unlinkDescription: "You will no longer be able to sign in with it. Your password and other sign-in methods keep working.",
	unlinkConfirm: "Unlink account",
	unlinking: "Unlinking…",
	unlinkedTitle: "Account unlinked",
};
