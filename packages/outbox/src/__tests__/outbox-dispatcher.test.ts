import { describe, expect, it } from "vitest";

import { OutboxDispatcher, OutboxPublisherUnavailableError, type OutboxMessage, type PreparedOutboxRow } from "../outbox-dispatcher";
import type { ClaimedOutboxRow, OutboxBacklog, OutboxDispatchLimits, OutboxDispatchStore, OutboxLogEntry, OutboxRetryPolicy } from "../outbox-ports";
import { computeOutboxRetryDelayMs } from "../outbox-row-settler";

/** The route this dispatcher claims. */
type Route = "broker";

type Topic = "orders";
interface Message extends OutboxMessage {
	readonly eventId: string;
}

const POLICY: OutboxRetryPolicy = { maxAttempts: 3, baseDelayMs: 1_000, maxDelayMs: 4_000, jitterRatio: 0.2 };
const LIMITS: OutboxDispatchLimits = { batchSize: 10, claimLeaseMs: 60_000, staleBacklogAgeMs: 300_000 };
const NOW = 1_000_000;

function row(id: string, attempts = 0, topic = "orders"): ClaimedOutboxRow {
	return { id, topic, partitionKey: null, attempts, payload: { type: "order.placed" } };
}

/** Rows that are not on the `orders` topic are malformed. */
function prepare(claimed: ClaimedOutboxRow): PreparedOutboxRow<Topic, Message> {
	return claimed.topic === "orders"
		? { kind: "ready", topic: "orders", message: { type: "order.placed", correlationId: claimed.id === "b" ? null : "corr", eventId: claimed.id } }
		: { kind: "malformed", error: `unknown topic "${claimed.topic}"` };
}

class Store implements OutboxDispatchStore<Route> {
	public readonly calls: string[] = [];
	public backlog: OutboxBacklog = { pendingCount: 0, oldestPendingCreatedAt: null, deadLetteredCount: 0 };

	public constructor(private readonly _rows: readonly ClaimedOutboxRow[]) {}

	public claimDue(limit: number, nowMs: number, leaseMs: number, route: Route): Promise<readonly ClaimedOutboxRow[]> {
		this.calls.push(`claim ${String(limit)} ${String(nowMs)} ${String(leaseMs)} ${route}`);
		return Promise.resolve(this._rows);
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

	public readBacklog(): Promise<OutboxBacklog> {
		return Promise.resolve(this.backlog);
	}
}

interface Logged {
	readonly level: "log" | "warn" | "error";
	readonly entry: OutboxLogEntry;
}

function dispatcherFor(store: Store, publish: (topic: Topic, message: Message) => Promise<void>): { dispatcher: OutboxDispatcher<Topic, Message, Route>; logs: Logged[] } {
	const logs: Logged[] = [];
	const dispatcher = new OutboxDispatcher<Topic, Message, Route>({
		store,
		route: "broker",
		publisher: { publish },
		clock: { nowEpochMs: (): number => NOW },
		logger: {
			log: (entry: OutboxLogEntry): void => {
				logs.push({ level: "log", entry });
			},
			warn: (entry: OutboxLogEntry): void => {
				logs.push({ level: "warn", entry });
			},
			error: (entry: OutboxLogEntry): void => {
				logs.push({ level: "error", entry });
			},
		},
		prepare,
		policy: POLICY,
		limits: LIMITS,
		random: (): number => 0.5,
	});
	return { dispatcher, logs };
}

const ok = (): Promise<void> => Promise.resolve();

describe("computeOutboxRetryDelayMs", () => {
	it("doubles from the base delay, caps it and applies the jitter either way", () => {
		expect([1, 2, 3, 4].map((attempt: number): number => computeOutboxRetryDelayMs(POLICY, attempt, (): number => 0.5))).toEqual([1_000, 2_000, 4_000, 4_000]);
		expect(computeOutboxRetryDelayMs(POLICY, 0, (): number => 0)).toBe(800);
		expect(computeOutboxRetryDelayMs({ ...POLICY, jitterRatio: 2 }, 1, (): number => 0)).toBe(0);
	});
});

describe("OutboxDispatcher", () => {
	it("publishes every claimed row in order and marks them in one go", async () => {
		const store = new Store([row("a"), row("b")]);
		const published: string[] = [];
		const { dispatcher, logs } = dispatcherFor(store, (_topic: Topic, message: Message): Promise<void> => {
			published.push(message.eventId);
			return Promise.resolve();
		});

		await expect(dispatcher.dispatchDue()).resolves.toEqual({ claimed: 2, published: 2, retried: 0, deadLettered: 0, released: 0 });
		expect(published).toEqual(["a", "b"]);
		expect(store.calls).toEqual([`claim 10 ${String(NOW)} 60000 broker`, "published a,b"]);
		expect(logs.map((logged: Logged) => logged.entry.event)).toEqual(["outbox.published", "outbox.published", "outbox.dispatch_summary"]);
		expect(logs.at(1)?.entry.correlationId).toBeNull();
	});

	it("does nothing and logs nothing for an empty claim", async () => {
		const store = new Store([]);
		const { dispatcher, logs } = dispatcherFor(store, ok);

		await expect(dispatcher.dispatchDue()).resolves.toEqual({ claimed: 0, published: 0, retried: 0, deadLettered: 0, released: 0 });
		expect(logs).toEqual([]);
	});

	it("dead-letters a malformed row at once and carries on", async () => {
		const store = new Store([row("bad", 0, "nowhere"), row("a")]);
		const { dispatcher, logs } = dispatcherFor(store, ok);

		await expect(dispatcher.dispatchDue()).resolves.toMatchObject({ published: 1, deadLettered: 1 });
		expect(store.calls).toContain('dead bad 0 unknown topic "nowhere"');
		expect(logs.find((logged: Logged) => logged.level === "error")?.entry).toMatchObject({ event: "outbox.dead_lettered", reason: "malformed" });
	});

	it("schedules a retry with backoff after a failed publish and releases the rest of the batch", async () => {
		const store = new Store([row("a"), row("b"), row("c")]);
		const { dispatcher } = dispatcherFor(store, (): Promise<void> => Promise.reject(new Error("broker said no")));

		await expect(dispatcher.dispatchDue()).resolves.toEqual({ claimed: 3, published: 0, retried: 1, deadLettered: 0, released: 2 });
		expect(store.calls).toContain(`retry a 1 broker said no ${String(NOW + 1_000)}`);
		expect(store.calls).toContain(`release b,c ${String(NOW + 1_000)}`);
	});

	it("dead-letters a row whose last attempt failed", async () => {
		const store = new Store([row("a", POLICY.maxAttempts - 1)]);
		const { dispatcher } = dispatcherFor(store, (): Promise<void> => Promise.reject(new Error("still down")));

		await expect(dispatcher.dispatchDue()).resolves.toMatchObject({ deadLettered: 1, retried: 0 });
		expect(store.calls).toContain(`dead a ${String(POLICY.maxAttempts)} still down`);
	});

	it("releases the whole remaining batch without spending an attempt while the publisher is unavailable", async () => {
		const store = new Store([row("a"), row("b")]);
		const { dispatcher, logs } = dispatcherFor(store, (): Promise<void> =>
			Promise.reject(new OutboxPublisherUnavailableError("not connected", { cause: new Error("ECONNREFUSED") })),
		);

		await expect(dispatcher.dispatchDue()).resolves.toEqual({ claimed: 2, published: 0, retried: 0, deadLettered: 0, released: 2 });
		expect(store.calls).toContain(`release a,b ${String(NOW + POLICY.baseDelayMs)}`);
		expect(logs.find((logged: Logged) => logged.level === "warn")?.entry).toMatchObject({ event: "outbox.publisher_unavailable", released: 2 });
		expect(new OutboxPublisherUnavailableError("x").name).toBe("OutboxPublisherUnavailableError");
	});

	it("warns about a stale backlog, and not about a fresh one", async () => {
		const stale = new Store([]);
		stale.backlog = { pendingCount: 4, oldestPendingCreatedAt: NOW - LIMITS.staleBacklogAgeMs, deadLetteredCount: 1 };
		const fresh = new Store([]);
		fresh.backlog = { pendingCount: 4, oldestPendingCreatedAt: NOW - 1, deadLetteredCount: 0 };
		const staleRun = dispatcherFor(stale, ok);
		const freshRun = dispatcherFor(fresh, ok);

		await staleRun.dispatcher.dispatchDue();
		await freshRun.dispatcher.dispatchDue();

		expect(staleRun.logs).toEqual([
			{ level: "warn", entry: { event: "outbox.backlog_stale", pendingCount: 4, oldestPendingAgeMs: LIMITS.staleBacklogAgeMs, deadLetteredCount: 1 } },
		]);
		expect(freshRun.logs).toEqual([]);
	});
});
