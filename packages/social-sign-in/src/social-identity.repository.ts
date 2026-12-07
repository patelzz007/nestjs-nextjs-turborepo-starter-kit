import type { SocialProvider } from "./contracts/index";
import type { SocialIdentity } from "./social-identity";

/**
 * Linked identities in the product's database, bound to one transaction. The product implements it over its own
 * client (repositories stay in the application, R3).
 *
 * **How to use:** `class PrismaSocialIdentityRepository implements SocialIdentityRepository { … }`.
 * **Where to use:** the product's unit-of-work scope.
 * **Design:** Repository + DIP — the flow depends on this port; ISP — only what signing in, linking, listing and
 * unlinking need.
 */
export interface SocialIdentityRepository {
	/** The live identity for this provider account, or `null`. */
	findByProviderSubject(provider: SocialProvider, subject: string): Promise<SocialIdentity | null>;
	/** The account's live identities, oldest link first. */
	listOf(userId: string): Promise<readonly SocialIdentity[]>;
	/** The account's live identity with this id, or `null` (another account's id reads as missing). */
	findOwnedBy(id: string, userId: string): Promise<SocialIdentity | null>;
	/** Adds a link; `false` when the provider account is already linked (the unique `(provider, subject)` refused it). */
	add(identity: SocialIdentity): Promise<boolean>;
	save(identity: SocialIdentity): Promise<void>;
	/** Soft-deletes the link at `now`. */
	unlink(identity: SocialIdentity, now: number): Promise<void>;
}
