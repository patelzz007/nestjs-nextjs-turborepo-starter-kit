// What this package's table needs from the product's row-level security declarations (packages plan R5): the product
// lists it under `MagicLinkToken`, and its declaration types check the rule name against its own vocabulary.

/** An account reads and writes only its own links; the sign-in flow (no session yet) runs as a system operation. */
export interface MagicLinkTokenPolicy {
	readonly name: "magic_link_tokens_own";
	readonly rule: "ownerOrSystem";
	readonly column: "userId";
}

/** `MagicLinkToken`: own rows, or a system operation. */
export const MAGIC_LINK_TOKEN_POLICIES: readonly MagicLinkTokenPolicy[] = [{ name: "magic_link_tokens_own", rule: "ownerOrSystem", column: "userId" }];
