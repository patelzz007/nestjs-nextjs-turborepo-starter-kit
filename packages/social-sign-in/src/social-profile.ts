import type { SocialProvider } from "./contracts/index";

/**
 * Who a provider says signed in, the same shape for every provider. `subject` is the provider's stable id for the
 * person (never the email: emails change and get recycled). `emailVerified` is `true` only when the provider asserts
 * the address was verified; a provider that does not say (Facebook, Microsoft without `xms_edov`) reads `false`.
 */
export interface SocialProfile {
	readonly provider: SocialProvider;
	readonly subject: string;
	readonly email: string | null;
	readonly emailVerified: boolean;
	readonly name: string | null;
	readonly pictureUrl: string | null;
}
