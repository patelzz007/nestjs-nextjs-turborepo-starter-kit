// ============================================
// signature-check.ts - What a signature scheme says about a request (ADR 081)
// ============================================
// One port per signature scheme (signatures/*): each is keyed with the provider's secret or public key and
// answers VALID, MISSING (nothing to check) or INVALID (wrong key, other bytes, or a signed timestamp outside
// the provider's tolerance). It never reads a field of the body as trusted before VALID.

import { createHash, timingSafeEqual } from "node:crypto";

import type { InboundWebhookRequest } from "./inbound-webhook-request";

/** A refused signature, and why (one line, for the log and the route's own message). */
export type RejectedSignatureCheck = { readonly verdict: "MISSING"; readonly reason: string } | { readonly verdict: "INVALID"; readonly reason: string };

/** What a signature scheme says about a request. */
export type SignatureCheck = { readonly verdict: "VALID" } | RejectedSignatureCheck;

/** A signature scheme, keyed for one provider (a scheme that signs a timestamp is also given the clock). */
export interface WebhookSignatureVerifier {
	verify(request: InboundWebhookRequest): SignatureCheck;
}

/** Now, in epoch milliseconds — what a timestamped scheme checks its tolerance against. */
export type EpochMsSource = () => number;

export const VALID_SIGNATURE: SignatureCheck = { verdict: "VALID" };

/**
 * The verdict for a request that carries nothing to check.
 *
 * **How to use:** `return missingSignature("no x-signature header")`.
 * **Where to use:** inside a {@link WebhookSignatureVerifier}.
 * **Design:** factory of the union's MISSING case.
 */
export function missingSignature(reason: string): RejectedSignatureCheck {
	return { verdict: "MISSING", reason };
}

/**
 * The verdict for a signature that does not verify.
 *
 * **How to use:** `return invalidSignature("signature does not match the body")`.
 * **Where to use:** inside a {@link WebhookSignatureVerifier}.
 * **Design:** factory of the union's INVALID case.
 */
export function invalidSignature(reason: string): RejectedSignatureCheck {
	return { verdict: "INVALID", reason };
}

/**
 * Whether two byte strings are equal, in time that depends on neither's content nor length: both are
 * hashed to a fixed-length digest first, so unequal lengths do not return early either.
 *
 * **How to use:** `constantTimeEquals(Buffer.from(presented, "hex"), expectedDigest)`.
 * **Where to use:** every comparison of a presented signature with the expected one.
 * **Design:** pure function (security control against timing attacks).
 */
export function constantTimeEquals(left: Buffer, right: Buffer): boolean {
	return timingSafeEqual(createHash("sha256").update(left).digest(), createHash("sha256").update(right).digest());
}
