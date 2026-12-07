// ============================================
// platform/infrastructure/outbox/outbox-email-relay.ts — email requests handed off to the email queue (ADR 060)
// ============================================
// The relay is `@kit/outbox`'s hand-off relay; here it is bound to the `email` route, the email-request envelope and
// the route registry the notifications context registers its target on (platform never imports that context). The
// target is idempotent by `emailLogId` (BullMQ dedupes the job id; delivery skips a row no longer `pending`).
//
// Design: Registry (late-bound target — DIP across contexts), Inheritance for configuration only (LSP), Strategy
// (`prepareEmailRequest`).

import {
	OutboxHandOffRelay,
	type ClaimedOutboxRow,
	type OutboxClock,
	type OutboxDispatchLimits,
	type OutboxHandOffStore,
	type OutboxHandOffTarget,
	type OutboxLogSink,
	type OutboxRetryPolicy,
	type PreparedHandOff,
} from "@kit/outbox";
import { NOTIFICATION_EMAIL_OUTBOX_TOPIC, NotificationEmailRequestedEnvelopeSchema, type NotificationEmailRequestedPayload } from "@workspace/shared";

import { OUTBOX_DISPATCH_LIMITS, OUTBOX_RETRY_POLICY } from "./outbox-dispatcher";
import type { ApiOutboxRoute } from "./outbox-routes";

/**
 * Where an email request row is handed off. The notifications context implements it: the BullMQ `emailSend` queue
 * (jobId = email log id) when Redis is configured, otherwise the inline delivery path.
 */
export type OutboxEmailRequestTarget = OutboxHandOffTarget<NotificationEmailRequestedPayload>;

/** Row-state transitions of the email relay. Implemented by `OutboxDispatchRepository`. */
export type OutboxEmailRelayStore = OutboxHandOffStore<ApiOutboxRoute>;

/**
 * The one email-request target, registered by the notifications module at startup.
 *
 * **How to use:** `registry.register(target)` once; the relay reads `registry.current()` on every sweep.
 * **Where to use:** provided by the outbox module, registered by notifications.
 * **Design:** Registry (late binding, so platform depends on the port, not the context).
 */
export class OutboxEmailRouteRegistry {
	private target: OutboxEmailRequestTarget | null = null;

	/**
	 * **How to use:** `registry.register(target)`.
	 * **Where to use:** the notifications module's init.
	 * **Design:** last registration wins (one target per process).
	 */
	public register(target: OutboxEmailRequestTarget): void {
		this.target = target;
	}

	/**
	 * **How to use:** `registry.current()`.
	 * **Where to use:** the relay.
	 * **Design:** `null` until notifications loads (the relay then does nothing).
	 */
	public current(): OutboxEmailRequestTarget | null {
		return this.target;
	}
}

/**
 * A stored row as an email request: the email topic and a valid envelope, else malformed (dead-lettered at once).
 *
 * **How to use:** passed as the relay's `prepare`.
 * **Where to use:** {@link OutboxEmailRelay}.
 * **Design:** Strategy; logs the `emailLogId` with every hand-off.
 */
export function prepareEmailRequest(row: ClaimedOutboxRow): PreparedHandOff<NotificationEmailRequestedPayload> {
	const envelope = NotificationEmailRequestedEnvelopeSchema.safeParse(row.payload);
	if (row.topic !== NOTIFICATION_EMAIL_OUTBOX_TOPIC || !envelope.success) {
		const error = envelope.success ? `unexpected topic "${row.topic}" for an email request` : `invalid email request envelope: ${envelope.error.message}`;
		return { kind: "malformed", error };
	}
	return { kind: "ready", request: envelope.data.payload, logFields: { emailLogId: envelope.data.payload.emailLogId } };
}

/**
 * Relays `notification.email.requested` outbox rows to the email target — never to Kafka.
 *
 * **How to use:** `new OutboxEmailRelay(store, registry, clock, logger)`; `relayDue()` per sweep, `relayOne(id)` after commit.
 * **Where to use:** `OutboxEmailRelayService`.
 * **Design:** see the file header.
 */
export class OutboxEmailRelay extends OutboxHandOffRelay<NotificationEmailRequestedPayload, ApiOutboxRoute> {
	/**
	 * **How to use:** see the class example.
	 * **Where to use:** `OutboxEmailRelayService`.
	 * **Design:** fixes the route, name and `prepare`; everything else is injected.
	 */
	public constructor(
		store: OutboxEmailRelayStore,
		routes: Pick<OutboxEmailRouteRegistry, "current">,
		clock: OutboxClock,
		logger: OutboxLogSink,
		policy: OutboxRetryPolicy = OUTBOX_RETRY_POLICY,
		limits: OutboxDispatchLimits = OUTBOX_DISPATCH_LIMITS,
		random: () => number = Math.random,
	) {
		super({
			store,
			route: "email",
			name: "email",
			currentTarget: (): OutboxEmailRequestTarget | null => routes.current(),
			prepare: prepareEmailRequest,
			clock,
			logger,
			policy,
			limits,
			random,
		});
	}
}
