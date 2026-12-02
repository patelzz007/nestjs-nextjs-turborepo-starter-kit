import {
	WebhookDeliveryListQuerySchema,
	WebhookEndpointListQuerySchema,
	type PaginatedServiceResult,
	type WebhookDeliveryListQuery,
	type WebhookDeliverySummary,
	type WebhookEndpointListQuery,
	type WebhookEndpointSummary,
} from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import type { ActorContext } from "../../../../../platform/application/actor-context";
import { WebhookDeliveryQueued, WebhookEventRecorded } from "../../domain/events/webhook.events";
import { WebhookEndpointNotFoundError } from "../../domain/errors/webhooks.errors";
import { FanOutWebhookEventAfterCommit, SendQueuedWebhookAfterCommit } from "../event-handlers/after-commit/send-webhooks-after-commit.event-handlers";
import type { WebhooksReadPort } from "../ports/webhooks-read.port";
import { GetWebhookEndpointHandler } from "../queries/get-webhook-endpoint/get-webhook-endpoint.handler";
import { GetWebhookEndpointQuery } from "../queries/get-webhook-endpoint/get-webhook-endpoint.query";
import { ListWebhookDeliveriesHandler } from "../queries/list-webhook-deliveries/list-webhook-deliveries.handler";
import { ListWebhookDeliveriesQuery } from "../queries/list-webhook-deliveries/list-webhook-deliveries.query";
import { ListWebhookEndpointsHandler } from "../queries/list-webhook-endpoints/list-webhook-endpoints.handler";
import { ListWebhookEndpointsQuery } from "../queries/list-webhook-endpoints/list-webhook-endpoints.query";
import type { DeliveryRun } from "../services/webhook-delivery-engine";
import { webhookEndpointSummaryOf } from "../services/webhook-endpoint-summary";
import { FakeMerchantAccess, FakeWebhookSecrets, InMemoryWebhooksStore, member, NOW, seedEndpoint, TENANT_ID } from "./fakes/webhooks.fakes";

const ENDPOINT_ID = "0193f2c4-0000-7000-8000-0000000e0001";
const EVENT_ID = "0193f2c4-0000-7000-8000-0000000f0001";

/** One page holding every item. */
function onePage<TItem>(items: readonly TItem[]): PaginatedServiceResult<TItem> {
	return { items: [...items], limit: items.length, total: items.length, page: 1, totalPages: 1, nextCursor: null, hasNext: false, hasPrevious: false };
}

/** The console's reads over a fixed set of endpoints, recording the tenant each one was asked for. */
class FixedWebhookReads implements WebhooksReadPort {
	public readonly tenantsRead: string[] = [];

	public constructor(private readonly endpoints: readonly WebhookEndpointSummary[]) {}

	public listEndpoints(_actor: ActorContext, tenantId: string, _query: WebhookEndpointListQuery): Promise<PaginatedServiceResult<WebhookEndpointSummary>> {
		this.tenantsRead.push(tenantId);
		return Promise.resolve(onePage(this.endpoints));
	}

	public findEndpoint(_actor: ActorContext, tenantId: string, endpointId: string): Promise<WebhookEndpointSummary | null> {
		this.tenantsRead.push(tenantId);
		return Promise.resolve(this.endpoints.find((endpoint: WebhookEndpointSummary): boolean => endpoint.id === endpointId) ?? null);
	}

	public listDeliveries(_actor: ActorContext, tenantId: string, _query: WebhookDeliveryListQuery): Promise<PaginatedServiceResult<WebhookDeliverySummary>> {
		this.tenantsRead.push(tenantId);
		return Promise.resolve(onePage<WebhookDeliverySummary>([]));
	}

	public findDelivery(): Promise<WebhookDeliverySummary | null> {
		return Promise.resolve(null);
	}
}

/** The engine's after-commit surface: records what it was asked, and fails when told to. */
class RecordingEngine {
	public readonly fannedOut: string[] = [];
	public readonly delivered: string[] = [];
	public fanOutFailure: Error | null = null;

	public fanOut(eventId: string): Promise<readonly string[]> {
		if (this.fanOutFailure !== null) {
			return Promise.reject(this.fanOutFailure);
		}
		this.fannedOut.push(eventId);
		return Promise.resolve(["delivery-1", "delivery-2"]);
	}

	public deliverSafely(deliveryId: string): Promise<DeliveryRun | null> {
		this.delivered.push(deliveryId);
		return Promise.resolve("sent");
	}
}

describe("webhook console reads", () => {
	let access: FakeMerchantAccess;
	let reads: FixedWebhookReads;

	beforeEach(() => {
		access = new FakeMerchantAccess();
		const store = new InMemoryWebhooksStore();
		reads = new FixedWebhookReads([webhookEndpointSummaryOf(seedEndpoint(store, new FakeWebhookSecrets(), ENDPOINT_ID))]);
	});

	it("answers one endpoint of the member's tenant, and not found for an unknown one", async () => {
		const handler = new GetWebhookEndpointHandler(access, reads);

		await expect(handler.execute(new GetWebhookEndpointQuery(member(), TENANT_ID, ENDPOINT_ID))).resolves.toMatchObject({ id: ENDPOINT_ID });
		await expect(handler.execute(new GetWebhookEndpointQuery(member(), TENANT_ID, "missing"))).rejects.toBeInstanceOf(WebhookEndpointNotFoundError);
		expect(access.checks).toHaveLength(2);
	});

	it("lists the tenant's endpoints and its delivery log after checking the member", async () => {
		await expect(
			new ListWebhookEndpointsHandler(access, reads).execute(new ListWebhookEndpointsQuery(member(), TENANT_ID, WebhookEndpointListQuerySchema.parse({}))),
		).resolves.toMatchObject({ total: 1 });
		await expect(
			new ListWebhookDeliveriesHandler(access, reads).execute(new ListWebhookDeliveriesQuery(member(), TENANT_ID, WebhookDeliveryListQuerySchema.parse({}))),
		).resolves.toMatchObject({ items: [], total: 0 });

		expect(reads.tenantsRead).toEqual([TENANT_ID, TENANT_ID]);
		expect(access.checks).toHaveLength(2);
	});

	it("reads nothing for someone who is not a member", async () => {
		access.denied = true;

		await expect(new GetWebhookEndpointHandler(access, reads).execute(new GetWebhookEndpointQuery(member(), TENANT_ID, ENDPOINT_ID))).rejects.toThrow("forbidden");
		expect(reads.tenantsRead).toEqual([]);
	});
});

describe("webhook after-commit handlers", () => {
	it("fans a recorded event out and makes each delivery's first attempt at once", async () => {
		const engine = new RecordingEngine();

		await new FanOutWebhookEventAfterCommit(engine).handle(new WebhookEventRecorded(NOW, EVENT_ID, TENANT_ID));

		expect(engine.fannedOut).toEqual([EVENT_ID]);
		expect(engine.delivered).toEqual(["delivery-1", "delivery-2"]);
	});

	it("only logs a fan-out that failed: the sweeper takes the event on its next tick", async () => {
		const engine = new RecordingEngine();
		engine.fanOutFailure = new Error("database down");

		await expect(new FanOutWebhookEventAfterCommit(engine).handle(new WebhookEventRecorded(NOW, EVENT_ID, TENANT_ID))).resolves.toBeUndefined();
		expect(engine.delivered).toEqual([]);
	});

	it("sends a member's queued test or redelivery right after its commit", async () => {
		const engine = new RecordingEngine();

		await new SendQueuedWebhookAfterCommit(engine).handle(new WebhookDeliveryQueued(NOW, "delivery-9", TENANT_ID));

		expect(engine.delivered).toEqual(["delivery-9"]);
	});
});
