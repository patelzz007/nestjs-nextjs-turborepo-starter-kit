// ============================================
// channel-delivery-outcome.ts — what one provider answer means for its delivery
// ============================================
// A push or SMS provider answers sent / disabled / invalid destination / failed (retryable or not). A
// retryable failure goes back to QUEUED (and the job is retried with back-off) until the attempt budget
// is spent; then, like a permanent failure, it is FAILED.

import type { ChannelSendResult } from "@kit/core";

/** What the delivery becomes after one provider answer. */
export type ChannelDeliveryOutcome =
	/** The provider accepted it. */
	| { readonly kind: "sent"; readonly providerMessageId: string }
	/** The channel is switched off: nothing was attempted (record it as suppressed, not failed). */
	| { readonly kind: "provider-disabled" }
	/** The destination is gone (an expired push token, a dead number): stop sending there. */
	| { readonly kind: "invalid-destination"; readonly error: string }
	/** A passing failure with attempts left: back to the queue, and the job retries. */
	| { readonly kind: "retry"; readonly error: string }
	/** A permanent failure, or the attempts are spent. */
	| { readonly kind: "failed"; readonly error: string };

/**
 * Turns one provider answer into the delivery's next state, given the attempt just made (1-based) and the budget.
 *
 * **Design:** pure decision function (single responsibility) — the product's worker writes the state and throws
 * for `retry`; the rule "retry only while attempts remain" lives once, here.
 *
 * **How to use:** `const outcome = channelDeliveryOutcome(await sender.send(message), delivery.attempts + 1, MAX_ATTEMPTS);`
 * then `switch (outcome.kind)` to write the row, and rethrow for `"retry"` so the queue backs off.
 *
 * **Where to use:** in the push / SMS delivery worker, right after the provider call (outside any transaction).
 */
export function channelDeliveryOutcome(result: ChannelSendResult, attempt: number, maxAttempts: number): ChannelDeliveryOutcome {
	switch (result.kind) {
		case "sent":
			return { kind: "sent", providerMessageId: result.providerMessageId };
		case "disabled":
			return { kind: "provider-disabled" };
		case "invalid-destination":
			return { kind: "invalid-destination", error: result.error };
		case "failed":
			return result.retryable && attempt < maxAttempts ? { kind: "retry", error: result.error } : { kind: "failed", error: result.error };
	}
}
