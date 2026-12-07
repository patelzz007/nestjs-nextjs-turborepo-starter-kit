// What this package's tables need from the product's row-level security declarations (packages plan R5): the product
// lists them under `SocialIdentity` and `SocialSignInAttempt`, and its declaration types check the rule names against
// its own vocabulary.

/** An account reads and writes only its own linked identities; sign-in (no session yet) runs as a system operation. */
export interface SocialIdentityPolicy {
	readonly name: "social_identities_own";
	readonly rule: "ownerOrSystem";
	readonly column: "userId";
}

/** Started sign-ins are touched only by the sign-in flow's system operations. */
export interface SocialSignInAttemptPolicy {
	readonly name: "social_sign_in_attempts_system";
	readonly rule: "system";
}

/** `SocialIdentity`: own rows, or a system operation. */
export const SOCIAL_IDENTITY_POLICIES: readonly SocialIdentityPolicy[] = [{ name: "social_identities_own", rule: "ownerOrSystem", column: "userId" }];

/** `SocialSignInAttempt`: system operations only. */
export const SOCIAL_SIGN_IN_ATTEMPT_POLICIES: readonly SocialSignInAttemptPolicy[] = [{ name: "social_sign_in_attempts_system", rule: "system" }];
