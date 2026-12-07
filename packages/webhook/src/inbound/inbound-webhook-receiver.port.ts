// The one path every inbound webhook takes: verify → claim (provider, delivery id) → hand to the owning module →
// record the outcome. A receiving module keeps its route, its responses and its handler; it hands the receiver its
// keyed verifier, its provider profile, the errors its route answers with, and its handler. A redelivery answers
// `{ kind: "duplicate" }` (the route answers its provider's usual 2xx) without reaching the handler.

import type { ActorContext } from "@kit/core";
import type { InboundWebhookRequest, RejectedSignatureCheck, WebhookSignatureVerifier } from "@kit/signature";

import type { InboundWebhookEnvelope, InboundWebhookProfile } from "./inbound-webhook-profile";

/** What the owning context made of a verified, first-seen delivery. */
export interface InboundWebhookHandling<TResult> {
	/** RECORDED (applied or stored), DUPLICATE (it already had it) or IGNORED (verified, nothing to act on). */
	readonly outcome: "RECORDED" | "DUPLICATE" | "IGNORED";
	readonly result: TResult;
	/** The event's name when only the owner can read it from the body; omitted keeps the profile's. */
	readonly eventType?: string;
}

/** One received request, and what its route does with each turn of it. */
export interface ReceiveWebhookInput<TResult, TProvider extends string = string> {
	readonly actor: ActorContext;
	readonly profile: InboundWebhookProfile<TProvider>;
	readonly request: InboundWebhookRequest;
	/** The provider's key on this server; null when none is configured (nothing can be verified). */
	readonly verifier: WebhookSignatureVerifier | null;
	/** The status the route answers a delivery it accepted with (its `@HttpCode`), recorded on the row. */
	readonly successStatus: number;
	/** The route's answer when it has no key (a 503, so the provider retries): logged, then thrown. */
	notConfigured(): Error;
	/** The route's answer to a missing or bad signature (its own status and message): logged, then thrown. */
	rejected(check: RejectedSignatureCheck): Error;
	/** Hands the delivery to its owning context. What it throws is logged (REJECTED for a 4xx, FAILED otherwise), then rethrown. */
	handle(envelope: InboundWebhookEnvelope): Promise<InboundWebhookHandling<TResult>>;
}

/** What became of a verified request: a redelivery answered without processing, or the owner's handling. */
export type WebhookReception<TResult> = { readonly kind: "duplicate" } | ({ readonly kind: "handled" } & InboundWebhookHandling<TResult>);

export interface InboundWebhookReceiverPort<TProvider extends string = string> {
	receive<TResult>(input: ReceiveWebhookInput<TResult, TProvider>): Promise<WebhookReception<TResult>>;
}
