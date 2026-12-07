import type { SocialSignInAttempt } from "./social-sign-in-attempt";

/**
 * Started social sign-ins in the product's database, bound to one transaction. The product implements it over its own
 * client (repositories stay in the application, R3).
 *
 * **How to use:** `class PrismaSocialSignInAttemptRepository implements SocialSignInAttemptRepository { … }`.
 * **Where to use:** the product's unit-of-work scope.
 * **Design:** Repository + DIP — the flow depends on this port, never on a database client; ISP — only what starting,
 * completing and retiring attempts need.
 */
export interface SocialSignInAttemptRepository {
	/** The attempt with this state digest (used or not, expired or not; not soft-deleted), or `null`. */
	findByStateDigest(stateDigest: string): Promise<SocialSignInAttempt | null>;
	add(attempt: SocialSignInAttempt): Promise<void>;
	/** Writes a consumed attempt as a compare-and-set on `usedAt IS NULL`; `false` when another request used it first. */
	saveConsumed(attempt: SocialSignInAttempt): Promise<boolean>;
	/** Soft-deletes attempts used or expired before `now - graceMs`; how many. */
	retireStale(now: number, graceMs: number): Promise<number>;
}
