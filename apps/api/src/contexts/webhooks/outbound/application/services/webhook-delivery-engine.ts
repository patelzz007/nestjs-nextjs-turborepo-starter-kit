import { Logger } from "@nestjs/common";
import { WebhookDeliveryEngine as KitWebhookDeliveryEngine, type DeliveryRetryPolicy, type StoredWebhookEvent, type WebhookEndpointAutoDisabled } from "@kit/webhook";
import {
	WebhookEventEnvelopeSchema,
	WebhookEventTypeSchema,
	type JsonValue,
	type WebhookEventDraft,
	type WebhookEventType,
	type WebhookSubscribableEventType,
} from "@workspace/shared";

import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import type { Clock } from "@kit/core";
import type { SystemOperationName } from "../../../../../platform/application/system-operation-names";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import { WEBHOOK_ENDPOINT_AUTO_DISABLED_NOTIFICATION } from "../../../../notifications/public-api";
import type { WebhookIdGenerator } from "../ports/webhook-ids.port";
import type { WebhookSecretsPort } from "../ports/webhook-secrets.port";
import type { WebhookSenderPort } from "../ports/webhook-sender.port";
import { WEBHOOKS_DELIVER_OPERATION, WEBHOOKS_RETENTION_OPERATION, WEBHOOKS_SWEEP_OPERATION } from "../ports/webhooks-outbound.tokens";
import type { WebhooksScope } from "../webhooks-scope";

// The pipeline is @kit/webhook's (ADR 082); here it runs under this product's system operations, sends only what the
// public catalogue describes, and tells a tenant's owners when one of their endpoints turned itself off.
export {
	WEBHOOK_DELIVERY_LEASE_MS,
	WEBHOOK_EVENT_RETENTION_MS,
	WEBHOOK_FAN_OUT_GRACE_MS,
	WEBHOOK_SEND_CONCURRENCY,
	WEBHOOK_SWEEP_BATCH,
	type DeliveryRun,
	type SweepResult,
} from "@kit/webhook";

export interface WebhookDeliveryEngineDeps {
	readonly uow: UnitOfWork<WebhooksScope>;
	readonly secrets: WebhookSecretsPort;
	readonly sender: WebhookSenderPort;
	readonly ids: WebhookIdGenerator;
	readonly clock: Clock;
	readonly random: () => number;
	readonly policy?: DeliveryRetryPolicy;
}

/** The body sent for a stored event: the public envelope, re-validated (nothing leaves that the catalogue does not describe). */
function webhookEnvelope(event: StoredWebhookEvent): JsonValue {
	return WebhookEventEnvelopeSchema.parse({
		id: event.id,
		apiVersion: event.apiVersion,
		createdAt: event.occurredAt,
		tenantId: event.tenantId,
		type: event.eventType,
		data: event.payload,
	});
}

/** Tells the tenant's owners (in the same transaction); `false` when the tenant is gone. */
async function tellOwners(scope: WebhooksScope, event: WebhookEndpointAutoDisabled): Promise<boolean> {
	const facts = await scope.tenantOwners.reviewNoticeFacts(event.tenantId);
	if (facts === null) {
		return false;
	}
	for (const userId of facts.ownerUserIds) {
		await scope.notify.notify({
			type: WEBHOOK_ENDPOINT_AUTO_DISABLED_NOTIFICATION,
			recipient: { kind: "user", userId },
			payload: { endpointId: event.endpointId, endpointUrl: event.url, tenantSlug: facts.slug, consecutiveFailures: event.consecutiveFailures },
			dedupeKey: `webhook-endpoint-auto-disabled:${event.endpointId}:${String(event.occurredAt)}`,
			tenantId: event.tenantId,
		});
	}
	return true;
}

/** The outgoing webhook pipeline of this product (ADR 082). */
export class WebhookDeliveryEngine extends KitWebhookDeliveryEngine<WebhooksScope, SystemOperationName, WebhookSubscribableEventType, WebhookEventType, WebhookEventDraft> {
	public constructor(deps: WebhookDeliveryEngineDeps) {
		super({
			...deps,
			operations: { sweep: WEBHOOKS_SWEEP_OPERATION, deliver: WEBHOOKS_DELIVER_OPERATION, retention: WEBHOOKS_RETENTION_OPERATION },
			systemActor: (operation: SystemOperationName, tenantId: string | null, reason: string): ActorContext => systemActor(operation, "job", tenantId, reason, null),
			catalogue: { eventType: (raw: string): WebhookEventType => WebhookEventTypeSchema.parse(raw), testType: "webhook.test", envelope: webhookEnvelope },
			onEndpointAutoDisabled: tellOwners,
			log: new Logger(WebhookDeliveryEngine.name),
		});
	}
}
