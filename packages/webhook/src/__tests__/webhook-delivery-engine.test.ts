import { defineActorContext, type ActorContext, type UnitOfWork } from "@kit/core";
import { epochMs, type EpochMs, type JsonValue } from "@kit/core/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import type { WebhookDeliveryStatus } from "../contracts/outbound";
import type { DeliveryRetryPolicy, DeliveryTransition } from "../outbound/delivery-retry.policy";
import {
	WEBHOOK_EVENT_RETENTION_MS,
	WEBHOOK_FAN_OUT_GRACE_MS,
	WEBHOOK_SWEEP_BATCH,
	WebhookDeliveryEngine,
	type DeliveryRun,
	type WebhookDeliveryLog,
} from "../outbound/webhook-delivery-engine";
import { WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD, WebhookEndpoint, type WebhookEventCatalogue } from "../outbound/webhook-endpoint.aggregate";
import type { WebhookEndpointAutoDisabled } from "../outbound/webhook.events";
import type { WebhookSendOutcome, WebhookSendRequest } from "../outbound/webhook-sender.port";
import type {
	DeliveryAttemptRecord,
	NewWebhookDelivery,
	NewWebhookEvent,
	StoredWebhookDelivery,
	StoredWebhookEvent,
	WebhookDeliveryRepository,
	WebhookDeliveryScope,
	WebhookEndpointRepository,
	WebhookEventStore,
} from "../outbound/webhooks.repositories";

type Operation = "webhooks.sweep" | "webhooks.deliver" | "webhooks.retention";
type EventType = "order.paid" | "webhook.test";
type Subscribable = "order.paid";
type Scope = WebhookDeliveryScope<Subscribable, EventType, { readonly type: EventType }>;

const NOW: EpochMs = epochMs(1_800_000_000_000);
const ACTORS = defineActorContext<Operation>(z.enum(["webhooks.sweep", "webhooks.deliver", "webhooks.retention"]));
const CATALOGUE: WebhookEventCatalogue<Subscribable> = { subscribedTypes: (types) => types, testType: "webhook.test" };
const EventTypeSchema = z.enum(["order.paid", "webhook.test"]);

function newEndpoint(id: string): WebhookEndpoint<Subscribable> {
	const endpoint = WebhookEndpoint.register<Subscribable>(
		{
			id,
			tenantId: "t-1",
			url: `https://hooks.example.com/${id}`,
			description: "",
			eventTypes: ["order.paid"],
			secret: { ciphertext: `sealed-${id}`, hint: "…abcd" },
			createdByUserId: "u-1",
		},
		NOW,
		CATALOGUE,
	);
	return WebhookEndpoint.restore(endpoint.snapshot, CATALOGUE);
}

class Endpoints implements WebhookEndpointRepository<Subscribable, EventType> {
	public readonly rows = new Map<string, WebhookEndpoint<Subscribable>>();
	public saveConflicts = 0;

	public lockTenantEndpoints(): Promise<void> {
		return Promise.resolve();
	}
	public countLive(): Promise<number> {
		return Promise.resolve(this.rows.size);
	}
	public add(endpoint: WebhookEndpoint<Subscribable>): Promise<void> {
		this.rows.set(endpoint.id, endpoint);
		return Promise.resolve();
	}
	public findLive(_tenantId: string, endpointId: string): Promise<WebhookEndpoint<Subscribable> | null> {
		return this.findById(endpointId);
	}
	public findById(endpointId: string): Promise<WebhookEndpoint<Subscribable> | null> {
		const row = this.rows.get(endpointId);
		return Promise.resolve(row === undefined ? null : WebhookEndpoint.restore(row.snapshot, CATALOGUE));
	}
	public save(endpoint: WebhookEndpoint<Subscribable>): Promise<boolean> {
		if (this.saveConflicts > 0) {
			this.saveConflicts -= 1;
			return Promise.resolve(false);
		}
		this.rows.set(endpoint.id, endpoint);
		return Promise.resolve(true);
	}
	public idsReceiving(_tenantId: string, type: EventType): Promise<readonly string[]> {
		return Promise.resolve([...this.rows.values()].filter((row) => row.receives(type)).map((row) => row.id));
	}
}

class Events implements WebhookEventStore<{ readonly type: EventType }> {
	public readonly rows = new Map<string, StoredWebhookEvent>();
	public purgeRounds: number[] = [];

	public append(event: NewWebhookEvent<{ readonly type: EventType }>): Promise<void> {
		this.rows.set(event.id, {
			id: event.id,
			tenantId: event.tenantId,
			eventType: event.draft.type,
			apiVersion: "1",
			payload: {},
			occurredAt: event.occurredAt,
			fannedOutAt: null,
		});
		return Promise.resolve();
	}
	public find(eventId: string): Promise<StoredWebhookEvent | null> {
		return Promise.resolve(this.rows.get(eventId) ?? null);
	}
	public unfannedIdsBefore(cutoff: EpochMs): Promise<readonly string[]> {
		return Promise.resolve([...this.rows.values()].filter((row) => row.fannedOutAt === null && row.occurredAt < cutoff).map((row) => row.id));
	}
	public markFannedOut(eventId: string, now: EpochMs): Promise<boolean> {
		const row = this.rows.get(eventId);
		if (row === undefined) {
			return Promise.resolve(false);
		}
		this.rows.set(eventId, { ...row, fannedOutAt: now });
		return Promise.resolve(true);
	}
	public purgeCreatedBefore(): Promise<number> {
		return Promise.resolve(this.purgeRounds.shift() ?? 0);
	}
}

interface DeliveryRow extends StoredWebhookDelivery {
	readonly attemptsSeen: readonly DeliveryAttemptRecord[];
	readonly cancelledReason: string | null;
}

class Deliveries implements WebhookDeliveryRepository<EventType> {
	public readonly rows = new Map<string, DeliveryRow>();
	public claimRefused = false;
	public recordRefused = false;

	public createPending(deliveries: readonly NewWebhookDelivery<EventType>[]): Promise<void> {
		for (const delivery of deliveries) {
			this.rows.set(delivery.id, { ...delivery, status: "PENDING", attempts: 0, nextAttemptAt: delivery.dueAt, attemptsSeen: [], cancelledReason: null });
		}
		return Promise.resolve();
	}
	public pendingIdsOfEvent(eventId: string): Promise<readonly string[]> {
		return Promise.resolve([...this.rows.values()].filter((row) => row.eventId === eventId && row.status === "PENDING").map((row) => row.id));
	}
	public findInTenant(_tenantId: string, deliveryId: string): Promise<StoredWebhookDelivery | null> {
		return this.findById(deliveryId);
	}
	public findById(deliveryId: string): Promise<StoredWebhookDelivery | null> {
		return Promise.resolve(this.rows.get(deliveryId) ?? null);
	}
	public claim(): Promise<boolean> {
		return Promise.resolve(!this.claimRefused);
	}
	public recordAttempt(deliveryId: string, _previousAttempts: number, transition: DeliveryTransition, attempt: DeliveryAttemptRecord): Promise<boolean> {
		const row = this.rows.get(deliveryId);
		if (row === undefined || this.recordRefused) {
			return Promise.resolve(false);
		}
		this.rows.set(deliveryId, {
			...row,
			status: transition.status,
			attempts: transition.attempts,
			nextAttemptAt: transition.nextAttemptAt,
			attemptsSeen: [...row.attemptsSeen, attempt],
		});
		return Promise.resolve(true);
	}
	public cancel(deliveryId: string, reason: string): Promise<boolean> {
		const row = this.rows.get(deliveryId);
		if (row === undefined) {
			return Promise.resolve(false);
		}
		this.rows.set(deliveryId, { ...row, status: "CANCELLED", cancelledReason: reason });
		return Promise.resolve(true);
	}
	public requeue(): Promise<boolean> {
		return Promise.resolve(false);
	}
	public dueIds(now: EpochMs): Promise<readonly string[]> {
		return Promise.resolve([...this.rows.values()].filter((row) => row.nextAttemptAt !== null && row.nextAttemptAt <= now && isOpen(row.status)).map((row) => row.id));
	}
}

function isOpen(status: WebhookDeliveryStatus): boolean {
	return status === "PENDING" || status === "FAILED";
}

interface Harness {
	readonly engine: WebhookDeliveryEngine<Scope, Operation, Subscribable, EventType, { readonly type: EventType }>;
	readonly endpoints: Endpoints;
	readonly events: Events;
	readonly deliveries: Deliveries;
	readonly sent: WebhookSendRequest[];
	readonly operations: Operation[];
	readonly told: WebhookEndpointAutoDisabled[];
	readonly errors: string[];
	readonly warnings: string[];
	answer: WebhookSendOutcome;
	tell: boolean;
}

function harness(policy?: DeliveryRetryPolicy): Harness {
	const endpoints = new Endpoints();
	const events = new Events();
	const deliveries = new Deliveries();
	const scope: Scope = { endpoints, webhookEvents: events, deliveries };
	const operations: Operation[] = [];
	const uow: UnitOfWork<Scope, Operation> = {
		run: (_actor, work) => work(scope),
		runSystemOperation: (operation, _actor, work) => {
			operations.push(operation);
			return work(scope);
		},
	};
	let id = 0;
	const log: WebhookDeliveryLog = {
		error: (line) => {
			state.errors.push(`${line.event}:${line.deliveryId}:${line.error}`);
		},
		warn: (line) => {
			state.warnings.push(`${line.event}:${line.endpointId}`);
		},
	};
	const state: Harness = {
		endpoints,
		events,
		deliveries,
		sent: [],
		operations,
		told: [],
		errors: [],
		warnings: [],
		answer: { succeeded: true, statusCode: 200, error: null, durationMs: 12 },
		tell: true,
		engine: new WebhookDeliveryEngine<Scope, Operation, Subscribable, EventType, { readonly type: EventType }>({
			uow,
			operations: { sweep: "webhooks.sweep", deliver: "webhooks.deliver", retention: "webhooks.retention" },
			systemActor: (operation: Operation, tenantId: string | null, reason: string): ActorContext<Operation> => ACTORS.systemActor(operation, "job", tenantId, reason, null),
			catalogue: {
				eventType: (raw: string): EventType => EventTypeSchema.parse(raw),
				testType: "webhook.test",
				envelope: (event: StoredWebhookEvent): JsonValue => ({ id: event.id, type: event.eventType, data: event.payload }),
			},
			onEndpointAutoDisabled: (_scope: Scope, event: WebhookEndpointAutoDisabled): Promise<boolean> => {
				state.told.push(event);
				return Promise.resolve(state.tell);
			},
			secrets: {
				isConfigured: () => true,
				create: () => ({ plaintext: "whsec_x", sealed: { ciphertext: "c", hint: "h" } }),
				open: (ciphertext: string) => `open:${ciphertext}`,
			},
			sender: {
				send: (request: WebhookSendRequest): Promise<WebhookSendOutcome> => {
					state.sent.push(request);
					return Promise.resolve(state.answer);
				},
			},
			ids: { next: (): string => `id-${String((id += 1))}` },
			clock: { now: () => NOW },
			random: () => 0.5,
			log,
			...(policy === undefined ? {} : { policy }),
		}),
	};
	return state;
}

let h: Harness;

beforeEach(() => {
	h = harness();
});

async function eventWithDelivery(type: EventType = "order.paid"): Promise<string> {
	await h.endpoints.add(newEndpoint("ep-1"));
	await h.events.append({ id: "ev-1", tenantId: "t-1", draft: { type }, occurredAt: epochMs(NOW - WEBHOOK_FAN_OUT_GRACE_MS - 1) });
	const [deliveryId] = await h.engine.fanOut("ev-1", "t-1");
	return deliveryId ?? "missing";
}

describe("WebhookDeliveryEngine: fan-out", () => {
	it("creates one pending delivery per subscribed endpoint, once", async () => {
		await h.endpoints.add(newEndpoint("ep-1"));
		await h.endpoints.add(newEndpoint("ep-2"));
		await h.events.append({ id: "ev-1", tenantId: "t-1", draft: { type: "order.paid" }, occurredAt: NOW });

		await expect(h.engine.fanOut("ev-1", "t-1")).resolves.toStrictEqual(["id-1", "id-2"]);
		await expect(h.engine.fanOut("ev-1", "t-1")).resolves.toStrictEqual(["id-1", "id-2"]);
		expect(h.deliveries.rows.size).toBe(2);
		expect(h.operations).toStrictEqual(["webhooks.sweep", "webhooks.sweep"]);
	});

	it("never fans a test event out, and answers nothing for an unknown event", async () => {
		await h.endpoints.add(newEndpoint("ep-1"));
		await h.events.append({ id: "ev-test", tenantId: "t-1", draft: { type: "webhook.test" }, occurredAt: NOW });

		await expect(h.engine.fanOut("ev-test", "t-1")).resolves.toStrictEqual([]);
		await expect(h.engine.fanOut("ev-missing", null)).resolves.toStrictEqual([]);
		expect(h.deliveries.rows.size).toBe(0);
	});
});

describe("WebhookDeliveryEngine: delivering", () => {
	it("signs the catalogue's envelope with the endpoint's secret and records a success", async () => {
		const deliveryId = await eventWithDelivery();

		await expect(h.engine.deliver(deliveryId, "t-1")).resolves.toBe("sent");

		expect(h.sent).toHaveLength(1);
		expect(h.sent.at(0)?.url).toBe("https://hooks.example.com/ep-1");
		expect(JSON.parse(h.sent.at(0)?.body ?? "null")).toStrictEqual({ id: "ev-1", type: "order.paid", data: {} });
		expect(h.sent.at(0)?.headers["webhook-id"]).toBe(deliveryId);
		expect(h.deliveries.rows.get(deliveryId)).toMatchObject({ status: "SUCCEEDED", attempts: 1 });
		expect(h.endpoints.rows.get("ep-1")?.snapshot.lastDeliveryAt).toBe(NOW);
	});

	it("schedules a failed attempt again without touching the endpoint's health", async () => {
		const deliveryId = await eventWithDelivery();
		h.answer = { succeeded: false, statusCode: 500, error: "boom", durationMs: 5 };

		await h.engine.deliver(deliveryId, null);

		expect(h.deliveries.rows.get(deliveryId)).toMatchObject({ status: "FAILED", attempts: 1 });
		expect(h.endpoints.rows.get("ep-1")?.snapshot.lastDeliveryAt).toBeNull();
	});

	it("skips a delivery it does not find or cannot claim, and does not record an attempt someone else recorded", async () => {
		await expect(h.engine.deliver("missing", null)).resolves.toBe("skipped");
		const deliveryId = await eventWithDelivery();
		h.deliveries.claimRefused = true;
		await expect(h.engine.deliver(deliveryId, null)).resolves.toBe("skipped");

		h.deliveries.claimRefused = false;
		h.deliveries.recordRefused = true;
		await expect(h.engine.deliver(deliveryId, null)).resolves.toBe("sent");
		expect(h.endpoints.rows.get("ep-1")?.snapshot.lastDeliveryAt).toBeNull();
	});

	it("cancels a delivery whose endpoint is off or gone, or whose event is no longer kept", async () => {
		const deliveryId = await eventWithDelivery();
		const endpoint = newEndpoint("ep-1");
		endpoint.disable(NOW);
		h.endpoints.rows.set("ep-1", endpoint);
		await expect(h.engine.deliver(deliveryId, null)).resolves.toBe("cancelled");
		expect(h.deliveries.rows.get(deliveryId)?.cancelledReason).toContain("switched off or removed");

		h.endpoints.rows.delete("ep-1");
		await expect(h.engine.deliver(deliveryId, null)).resolves.toBe("cancelled");

		h.endpoints.rows.set("ep-1", newEndpoint("ep-1"));
		h.events.rows.delete("ev-1");
		await expect(h.engine.deliver(deliveryId, null)).resolves.toBe("cancelled");
		expect(h.deliveries.rows.get(deliveryId)?.cancelledReason).toBe("The event is no longer kept.");
		expect(h.sent).toStrictEqual([]);
	});
});

describe("WebhookDeliveryEngine: endpoint health", () => {
	async function deadDelivery(): Promise<string> {
		const deliveryId = await eventWithDelivery();
		const row = h.deliveries.rows.get(deliveryId);
		if (row !== undefined) {
			// The last attempt of the retry policy: a failure now is DEAD.
			h.deliveries.rows.set(deliveryId, { ...row, attempts: 9 });
		}
		h.answer = { succeeded: false, statusCode: null, error: "timeout", durationMs: 10_000 };
		return deliveryId;
	}

	it("turns the endpoint off at the threshold and tells the product, logging it", async () => {
		const deliveryId = await deadDelivery();
		const endpoint = newEndpoint("ep-1");
		for (let failure = 1; failure < WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD; failure += 1) {
			endpoint.recordDeliveryDead(NOW);
		}
		h.endpoints.rows.set("ep-1", WebhookEndpoint.restore(endpoint.snapshot, CATALOGUE));

		await h.engine.deliver(deliveryId, null);

		expect(h.deliveries.rows.get(deliveryId)?.status).toBe("DEAD");
		expect(h.endpoints.rows.get("ep-1")?.snapshot).toMatchObject({ status: "DISABLED", disabledReason: "FAILING" });
		expect(h.told.map((event) => event.endpointId)).toStrictEqual(["ep-1"]);
		expect(h.warnings).toStrictEqual(["webhooks.outbound.endpoint_auto_disabled:ep-1"]);
	});

	it("logs nothing more when there was nobody to tell", async () => {
		const deliveryId = await deadDelivery();
		const endpoint = newEndpoint("ep-1");
		for (let failure = 1; failure < WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD; failure += 1) {
			endpoint.recordDeliveryDead(NOW);
		}
		h.endpoints.rows.set("ep-1", WebhookEndpoint.restore(endpoint.snapshot, CATALOGUE));
		h.tell = false;

		await h.engine.deliver(deliveryId, null);

		expect(h.told).toHaveLength(1);
		expect(h.warnings).toStrictEqual([]);
	});

	it("gives up on the failure count after repeated conflicts, and ignores an endpoint removed meanwhile", async () => {
		const deliveryId = await deadDelivery();
		h.endpoints.saveConflicts = 3;
		await h.engine.deliver(deliveryId, null);
		expect(h.warnings).toStrictEqual(["webhooks.outbound.endpoint_health_conflict:ep-1"]);
	});

	it("does nothing to an endpoint that is gone by the time the attempt is recorded", async () => {
		const deliveryId = await deadDelivery();
		const findById = h.endpoints.findById.bind(h.endpoints);
		let reads = 0;
		h.endpoints.findById = (endpointId: string): Promise<WebhookEndpoint<Subscribable> | null> => {
			reads += 1;
			return reads === 1 ? findById(endpointId) : Promise.resolve(null);
		};

		await h.engine.deliver(deliveryId, null);

		expect(h.deliveries.rows.get(deliveryId)?.status).toBe("DEAD");
		expect(h.warnings).toStrictEqual([]);
	});
});

describe("WebhookDeliveryEngine: sweeping and retention", () => {
	it("fans out events that missed their immediate fan-out, then sends every due delivery", async () => {
		await h.endpoints.add(newEndpoint("ep-1"));
		await h.events.append({ id: "ev-1", tenantId: "t-1", draft: { type: "order.paid" }, occurredAt: epochMs(NOW - WEBHOOK_FAN_OUT_GRACE_MS - 1) });

		await expect(h.engine.sweepOnce()).resolves.toStrictEqual({ fannedOut: 1, attempted: 1 });
		expect(h.sent).toHaveLength(1);
	});

	it("logs a delivery that failed in the engine itself, and the sweep goes on", async () => {
		await eventWithDelivery();
		h.engine.deliver = (): Promise<DeliveryRun> => Promise.reject(new Error("db down"));

		await expect(h.engine.sweepOnce()).resolves.toStrictEqual({ fannedOut: 0, attempted: 1 });
		await expect(h.engine.deliverSafely("id-1")).resolves.toBeNull();
		expect(h.errors).toStrictEqual(["webhooks.outbound.deliver_failed:id-1:db down", "webhooks.outbound.deliver_failed:id-1:db down"]);
	});

	it("purges past the retention in rounds until a round is short", async () => {
		h.events.purgeRounds = [WEBHOOK_SWEEP_BATCH, 3];

		await expect(h.engine.purgeExpired()).resolves.toBe(WEBHOOK_SWEEP_BATCH + 3);
		expect(h.operations).toStrictEqual(["webhooks.retention", "webhooks.retention"]);
		expect(WEBHOOK_EVENT_RETENTION_MS).toBe(30 * 86_400_000);
	});

	it("uses the retry policy it is given", async () => {
		h = harness({ maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 });
		const deliveryId = await eventWithDelivery();
		h.answer = { succeeded: false, statusCode: 500, error: "boom", durationMs: 1 };

		await h.engine.deliver(deliveryId, null);

		expect(h.deliveries.rows.get(deliveryId)?.status).toBe("DEAD");
	});
});
