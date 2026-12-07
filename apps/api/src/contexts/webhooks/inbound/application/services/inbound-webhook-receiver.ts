import { Inject, Injectable, Logger } from "@nestjs/common";
import { InboundWebhookReceiver as KitInboundWebhookReceiver } from "@kit/webhook";
import type { ReceivedWebhookProvider } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import { KEPT_WEBHOOK_HEADERS } from "../../domain/kept-headers";
import type { ReceivedWebhookStorePort } from "../ports/received-webhook-store.port";
import type { WebhookFailureReaderPort } from "../ports/webhook-failure-reader.port";
import { RECEIVED_WEBHOOK_STORE, WEBHOOK_FAILURE_READER } from "../ports/webhooks-inbound.tokens";

// verify → claim → hand over → record is @kit/webhook's (ADR 081). This product's receiver keeps its providers'
// headers in the log and reports through the Nest logger.
export { deliveryInProgress, RECEIVED_WEBHOOK_CLAIM_LEASE_MS } from "@kit/webhook";

@Injectable()
export class InboundWebhookReceiver extends KitInboundWebhookReceiver<ReceivedWebhookProvider> {
	public constructor(
		@Inject(RECEIVED_WEBHOOK_STORE) store: ReceivedWebhookStorePort,
		@Inject(WEBHOOK_FAILURE_READER) failures: WebhookFailureReaderPort,
		@Inject(CLOCK) clock: Clock,
	) {
		super({ store, failures, clock, keptHeaders: KEPT_WEBHOOK_HEADERS, log: new Logger(InboundWebhookReceiver.name) });
	}
}
