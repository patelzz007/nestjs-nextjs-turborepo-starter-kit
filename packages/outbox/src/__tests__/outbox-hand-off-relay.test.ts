import { describe, expect, it } from "vitest";

import { OutboxHandOffRelay, type OutboxHandOffTarget, type PreparedHandOff } from "../outbox-hand-off-relay";
import type { ClaimedOutboxRow, OutboxDispatchLimits, OutboxHandOffStore, OutboxLogEntry, OutboxRetryPolicy } from "../outbox-ports";

type Route = "webhook";

interface Delivery {
	readonly deliveryId: string;
}

const NOW = 5_000;
const POLICY: OutboxRetryPolicy = { maxAttempts: 2, baseDelayMs: 100, maxDelayMs: 1_000, jitterRatio: 0 };
const LIMITS: OutboxDispatchLimits = { batchSize: 10, claimLeaseMs: 60_000, staleBacklogAgeMs: 300_000 };

function row(id: string, attempts = 0, topic = "webhooks"): ClaimedOutboxRow {
	return { id, topic, partitionKey: null, attempts, payload: { deliveryId: `d-${id}` } };
}

/** Rows off the `webhooks` topic are malformed. */
function prepare(claimed: ClaimedOutboxRow): PreparedHandOff<Delivery> {
	return claimed.topic === "webhooks"
		? { kind: "ready", request: { deliveryId: `d-${claimed.id}` }, logFields: { deliveryId: `d-${claimed.id}` } }
		: { kind: "malformed", error: "wrong topic" };
}

class Store implements OutboxHandOffStore<Route> {
	public readonly calls: string[] = [];

	private readonly _due: readonly ClaimedOutboxRow[];
	private readonly _byId: ClaimedOutboxRow | null;

	public constructor(due: readonly ClaimedOutboxRow[], byId: ClaimedOutboxRow | null = null) {
		this._due = due;
		this._byId = byId;
	}

	public claimDue(limit: number, nowMs: number, leaseMs: number, route: Route): Promise<readonly ClaimedOutboxRow[]> {
		this.calls.push(`claim ${String(limit)} ${String(nowMs)} ${String(leaseMs)} ${route}`);
		return Promise.resolve(this._due);
	}

	public claimById(id: string): Promise<ClaimedOutboxRow | null> {
		this.calls.push(`claim-one ${id}`);
		return Promise.resolve(this._byId);
	}

	public markPublished(ids: readonly string[]): Promise<void> {
		this.calls.push(`published ${ids.join(",")}`);
		return Promise.resolve();
	}

	public scheduleRetry(id: string, attempts: number, error: string, availableAtMs: number): Promise<void> {
		this.calls.push(`retry ${id} ${String(attempts)} ${error} ${String(availableAtMs)}`);
		return Promise.resolve();
	}

	public release(ids: readonly string[], availableAtMs: number): Promise<void> {
		this.calls.push(`release ${ids.join(",")} ${String(availableAtMs)}`);
		return Promise.resolve();
	}

	public markDeadLettered(id: string, attempts: number, error: string): Promise<void> {
		this.calls.push(`dead ${id} ${String(attempts)} ${error}`);
		return Promise.resolve();
	}
}

function relayWith(store: Store, target: OutboxHandOffTarget<Delivery> | null): { relay: OutboxHandOffRelay<Delivery, Route>; logs: OutboxLogEntry[] } {
	const logs: OutboxLogEntry[] = [];
	const record = (entry: OutboxLogEntry): void => {
		logs.push(entry);
	};
	const relay = new OutboxHandOffRelay<Delivery, Route>({
		store,
		route: "webhook",
		name: "webhook",
		currentTarget: (): OutboxHandOffTarget<Delivery> | null => target,
		prepare,
		clock: { nowEpochMs: (): number => NOW },
		logger: { log: record, warn: record, error: record },
		policy: POLICY,
		limits: LIMITS,
		random: (): number => 0.5,
	});
	return { relay, logs };
}

function targetFailingOn(failing: ReadonlySet<string>, handedOff: string[]): OutboxHandOffTarget<Delivery> {
	return {
		handOff: (request: Delivery): Promise<void> => {
			if (failing.has(request.deliveryId)) {
				return Promise.reject(new Error("queue down"));
			}
			handedOff.push(request.deliveryId);
			return Promise.resolve();
		},
	};
}

describe("OutboxHandOffRelay.relayDue", () => {
	it("does nothing without a registered target", async () => {
		const store = new Store([row("a")]);

		await expect(relayWith(store, null).relay.relayDue()).resolves.toBeNull();
		expect(store.calls).toStrictEqual([]);
	});

	it("hands off every row of its route in order, marking each, and logs one summary", async () => {
		const store = new Store([row("a"), row("b")]);
		const handedOff: string[] = [];
		const { relay, logs } = relayWith(store, targetFailingOn(new Set(), handedOff));

		await expect(relay.relayDue()).resolves.toStrictEqual({ claimed: 2, handedOff: 2, retried: 0, deadLettered: 0, released: 0 });
		expect(handedOff).toStrictEqual(["d-a", "d-b"]);
		expect(store.calls).toStrictEqual([`claim 10 ${String(NOW)} 60000 webhook`, "published a", "published b"]);
		expect(logs.map((entry) => entry.event)).toStrictEqual(["outbox.webhook_handed_off", "outbox.webhook_handed_off", "outbox.webhook_relay_summary"]);
		expect(logs.at(0)).toMatchObject({ eventId: "a", deliveryId: "d-a", attempt: 1 });
	});

	it("dead-letters a malformed row at once and carries on with the rest", async () => {
		const store = new Store([row("a", 0, "elsewhere"), row("b")]);
		const { relay } = relayWith(store, targetFailingOn(new Set(), []));

		await expect(relay.relayDue()).resolves.toMatchObject({ handedOff: 1, deadLettered: 1 });
		expect(store.calls).toContain("dead a 0 wrong topic");
	});

	it("on a failed hand-off schedules a retry and releases the rest of the batch until then", async () => {
		const store = new Store([row("a"), row("b"), row("c")]);
		const { relay, logs } = relayWith(store, targetFailingOn(new Set(["d-b"]), []));

		await expect(relay.relayDue()).resolves.toStrictEqual({ claimed: 3, handedOff: 1, retried: 1, deadLettered: 0, released: 1 });
		expect(store.calls).toContain(`retry b 1 queue down ${String(NOW + POLICY.baseDelayMs)}`);
		expect(store.calls).toContain(`release c ${String(NOW + POLICY.baseDelayMs)}`);
		expect(logs.map((entry) => entry.event)).toContain("outbox.webhook_hand_off_failed");
	});

	it("dead-letters a row out of attempts", async () => {
		const store = new Store([row("a", 1)]);
		const { relay } = relayWith(store, targetFailingOn(new Set(["d-a"]), []));

		await expect(relay.relayDue()).resolves.toMatchObject({ deadLettered: 1, retried: 0 });
		expect(store.calls).toContain("dead a 2 queue down");
	});

	it("logs no summary for an empty sweep", async () => {
		const { relay, logs } = relayWith(new Store([]), targetFailingOn(new Set(), []));

		await expect(relay.relayDue()).resolves.toMatchObject({ claimed: 0 });
		expect(logs).toStrictEqual([]);
	});
});

describe("OutboxHandOffRelay.relayOne", () => {
	it("answers no_target without a target, and not_claimed when a sweep got there first", async () => {
		await expect(relayWith(new Store([]), null).relay.relayOne("a")).resolves.toBe("no_target");
		await expect(relayWith(new Store([], null), targetFailingOn(new Set(), [])).relay.relayOne("a")).resolves.toBe("not_claimed");
	});

	it("hands off the claimed row, or settles its failure", async () => {
		await expect(relayWith(new Store([], row("a")), targetFailingOn(new Set(), [])).relay.relayOne("a")).resolves.toBe("handed_off");
		await expect(relayWith(new Store([], row("a")), targetFailingOn(new Set(["d-a"]), [])).relay.relayOne("a")).resolves.toBe("retry_scheduled");
		await expect(relayWith(new Store([], row("a", 0, "elsewhere")), targetFailingOn(new Set(), [])).relay.relayOne("a")).resolves.toBe("dead_lettered");
	});
});
