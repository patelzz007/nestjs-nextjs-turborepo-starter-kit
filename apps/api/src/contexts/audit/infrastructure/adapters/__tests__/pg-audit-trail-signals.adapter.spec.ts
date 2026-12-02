import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ListenConnection } from "../../../../../platform/infrastructure/database/pg-listen-connection";
import { AUDIT_TRAIL_CHANNEL } from "../audit-trail-listen-connection";
import { AUDIT_TRAIL_RECONNECT_MAX_MS, PgAuditTrailSignals, reconnectDelayMs } from "../pg-audit-trail-signals.adapter";

/** How the next connection behaves. */
interface FakeBehaviour {
	/** Its connect fails with this. */
	readonly connectFailure?: Error;
	/** Its connect waits until the test releases it. */
	readonly heldConnect?: boolean;
	/** Its close fails with this. */
	readonly closeFailure?: Error;
}

/** A listen connection the test drives: it records what the service did and lets the test notify or drop it. */
class FakeConnection implements ListenConnection {
	public readonly listened: string[] = [];
	public closed = false;
	public releaseConnect: () => void = (): void => undefined;
	private notificationListener: (channel: string, payload: string | null) => void = (): void => undefined;
	private closeListener: (error: Error | null) => void = (): void => undefined;

	public constructor(private readonly behaviour: FakeBehaviour = {}) {}

	public connect(): Promise<void> {
		if (this.behaviour.connectFailure !== undefined) {
			return Promise.reject(this.behaviour.connectFailure);
		}
		if (this.behaviour.heldConnect === true) {
			return new Promise<void>((resolve) => {
				this.releaseConnect = resolve;
			});
		}
		return Promise.resolve();
	}

	public listen(channel: string): Promise<void> {
		this.listened.push(channel);
		return Promise.resolve();
	}

	public onNotification(listener: (channel: string, payload: string | null) => void): void {
		this.notificationListener = listener;
	}

	public onClose(listener: (error: Error | null) => void): void {
		this.closeListener = listener;
	}

	public close(): Promise<void> {
		this.closed = true;
		return this.behaviour.closeFailure === undefined ? Promise.resolve() : Promise.reject(this.behaviour.closeFailure);
	}

	public notify(): void {
		this.notificationListener(AUDIT_TRAIL_CHANNEL, "AuditLog");
	}

	public drop(error: Error | null = new Error("connection lost")): void {
		this.closeListener(error);
	}
}

/** Lets the service's pending connect / listen promises settle. */
async function settle(): Promise<void> {
	await vi.advanceTimersByTimeAsync(0);
}

describe("PgAuditTrailSignals", () => {
	let connections: FakeConnection[];
	let failNext: boolean;
	let nextBehaviour: FakeBehaviour;
	let service: PgAuditTrailSignals;

	beforeEach(() => {
		vi.useFakeTimers();
		connections = [];
		failNext = false;
		nextBehaviour = {};
		service = new PgAuditTrailSignals((): FakeConnection => {
			const connection = new FakeConnection(failNext ? { connectFailure: new Error("refused") } : nextBehaviour);
			failNext = false;
			nextBehaviour = {};
			connections.push(connection);
			return connection;
		});
	});

	afterEach(async () => {
		await service.onModuleDestroy();
		vi.useRealTimers();
	});

	it("opens one listener for every subscriber, and closes it with the last", async () => {
		const first = service.observe().subscribe();
		const second = service.observe().subscribe();
		await settle();

		expect(connections).toHaveLength(1);
		expect(connections.at(0)?.listened).toEqual([AUDIT_TRAIL_CHANNEL]);

		first.unsubscribe();
		await settle();
		expect(connections.at(0)?.closed).toBe(false);
		second.unsubscribe();
		await settle();
		expect(connections.at(0)?.closed).toBe(true);
	});

	it("passes every notification on as a signal to every subscriber", async () => {
		const seen: string[] = [];
		const a = service.observe().subscribe((): void => {
			seen.push("a");
		});
		const b = service.observe().subscribe((): void => {
			seen.push("b");
		});
		await settle();

		connections.at(0)?.notify();

		expect(seen).toEqual(["a", "b"]);
		a.unsubscribe();
		b.unsubscribe();
	});

	it("reconnects after a lost connection with backoff, then signals once for what it may have missed", async () => {
		let signals = 0;
		const subscription = service.observe().subscribe((): void => {
			signals += 1;
		});
		await settle();

		connections.at(0)?.drop();
		expect(connections.at(0)?.closed).toBe(true);
		await vi.advanceTimersByTimeAsync(reconnectDelayMs(0) - 1);
		expect(connections).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);

		expect(connections).toHaveLength(2);
		expect(connections.at(1)?.listened).toEqual([AUDIT_TRAIL_CHANNEL]);
		expect(signals).toBe(1);
		subscription.unsubscribe();
	});

	it("backs off longer after each failed reconnect", async () => {
		const subscription = service.observe().subscribe();
		await settle();
		failNext = true;
		connections.at(0)?.drop();

		await vi.advanceTimersByTimeAsync(reconnectDelayMs(0));
		expect(connections).toHaveLength(2);
		await vi.advanceTimersByTimeAsync(reconnectDelayMs(1) - 1);
		expect(connections).toHaveLength(2);
		await vi.advanceTimersByTimeAsync(1);
		expect(connections).toHaveLength(3);
		subscription.unsubscribe();
	});

	it("does not reconnect once nobody is listening", async () => {
		const subscription = service.observe().subscribe();
		await settle();
		subscription.unsubscribe();
		await settle();

		connections.at(0)?.drop();
		await vi.advanceTimersByTimeAsync(AUDIT_TRAIL_RECONNECT_MAX_MS);

		expect(connections).toHaveLength(1);
	});

	it("says why it reconnects: the refusal's message, or that the connection ended", async () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockReturnValue(undefined);
		nextBehaviour = { connectFailure: new Error("too many clients") };
		const subscription = service.observe().subscribe();
		await settle();
		await vi.advanceTimersByTimeAsync(reconnectDelayMs(0));
		const [, reconnected] = connections;
		reconnected?.drop(null);

		expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
			"The audit trail listener lost its connection (too many clients); reconnecting in 1000 ms",
			"The audit trail listener lost its connection (ended); reconnecting in 1000 ms",
		]);
		subscription.unsubscribe();
	});

	it("closes a connection that finished connecting after the last subscriber left", async () => {
		nextBehaviour = { heldConnect: true };
		const subscription = service.observe().subscribe();
		await settle();
		subscription.unsubscribe();
		await settle();
		connections.at(0)?.releaseConnect();
		await settle();

		expect(connections.at(0)?.closed).toBe(true);
		expect(connections.at(0)?.listened).toEqual([AUDIT_TRAIL_CHANNEL]);
	});

	it("cancels a pending reconnect when the last subscriber leaves", async () => {
		const subscription = service.observe().subscribe();
		await settle();
		connections.at(0)?.drop();
		subscription.unsubscribe();
		await vi.advanceTimersByTimeAsync(AUDIT_TRAIL_RECONNECT_MAX_MS);

		expect(connections).toHaveLength(1);
	});

	it("logs a failed close at debug level only", async () => {
		const debug = vi.spyOn(Logger.prototype, "debug").mockReturnValue(undefined);
		nextBehaviour = { closeFailure: new Error("socket gone") };
		const subscription = service.observe().subscribe();
		await settle();
		subscription.unsubscribe();
		await settle();

		expect(debug).toHaveBeenCalledWith("Closing the audit trail listener failed: socket gone");
	});

	it("caps the backoff", () => {
		expect([0, 1, 2, 10].map(reconnectDelayMs)).toEqual([1_000, 2_000, 4_000, AUDIT_TRAIL_RECONNECT_MAX_MS]);
	});
});
