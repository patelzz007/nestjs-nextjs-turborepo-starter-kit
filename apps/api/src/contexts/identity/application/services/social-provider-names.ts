import type { SocialProvider } from "@kit/social-sign-in";

/** How the API names each sign-in provider in its messages. */
export const SOCIAL_PROVIDER_NAMES: Readonly<Record<SocialProvider, string>> = {
	GOOGLE: "Google",
	APPLE: "Apple",
	MICROSOFT: "Microsoft",
	GITHUB: "GitHub",
	FACEBOOK: "Facebook",
};
