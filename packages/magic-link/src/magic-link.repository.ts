import type { MagicLink } from "./magic-link";

/**
 * Magic links in the product's database, bound to one transaction. The product implements it over its own client
 * (repositories stay in the application, R3).
 *
 * **How to use:** `class PrismaMagicLinkRepository implements MagicLinkRepository { … }`.
 * **Where to use:** the product's unit-of-work scope.
 * **Design:** Repository + DIP — the kit's flow depends on this port, never on a database client; ISP — only what
 * requesting, redeeming and retiring links need.
 */
export interface MagicLinkRepository {
	/** The usable link with this token digest at `now` (unused, unexpired, not spent, not soft-deleted), or `null`. */
	findUsableByDigest(tokenDigest: string, now: number): Promise<MagicLink | null>;
	/** The newest usable link of the account at `now` (a code is checked against it), or `null`. */
	findLatestUsableOf(userId: string, now: number): Promise<MagicLink | null>;
	/** Expires every open link of the account at `now` (a new link replaces the old ones). */
	expireOpenLinksOf(userId: string, now: number): Promise<void>;
	add(link: MagicLink): Promise<void>;
	/** Writes a consumed link as a compare-and-set on `usedAt IS NULL`; `false` when another request used it first. */
	saveConsumed(link: MagicLink): Promise<boolean>;
	/** Counts one wrong code with one conditional increment; the new count, or `null` when the link is no longer usable. */
	recordFailedCode(linkId: string, now: number): Promise<number | null>;
	/** Soft-deletes links used before `now - usedRetentionMs` or expired before `now - expiredGraceMs`; how many. */
	retireStale(now: number, usedRetentionMs: number, expiredGraceMs: number): Promise<number>;
}
