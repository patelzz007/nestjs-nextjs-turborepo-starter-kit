import { createHash, randomBytes } from "node:crypto";

/** Random bytes in a PKCE verifier: 32 bytes encode to 43 base64url characters, RFC 7636's minimum length. */
const PKCE_VERIFIER_BYTES = 32;

/** A PKCE pair (RFC 7636): the verifier stays on the server, the S256 challenge goes in the authorization URL. */
export interface PkcePair {
	readonly verifier: string;
	readonly challenge: string;
}

/**
 * The S256 challenge of a verifier: base64url(SHA-256(verifier)).
 *
 * **How to use:** `pkceChallengeOf(verifier)`.
 * **Where to use:** building the authorization URL from a stored verifier; tests.
 * **Design:** SRP — the one transform RFC 7636 defines.
 */
export function pkceChallengeOf(verifier: string): string {
	return createHash("sha256").update(verifier).digest("base64url");
}

/**
 * A fresh PKCE pair. The verifier proves the code exchange comes from whoever started the sign-in, so a stolen code
 * is useless on its own.
 *
 * **How to use:** `const { verifier, challenge } = pkcePair();`.
 * **Where to use:** starting a sign-in ({@link socialSignInSecrets} does it).
 * **Design:** SRP — randomness and the transform, nothing stored.
 */
export function pkcePair(): PkcePair {
	const verifier = randomBytes(PKCE_VERIFIER_BYTES).toString("base64url");
	return { verifier, challenge: pkceChallengeOf(verifier) };
}
