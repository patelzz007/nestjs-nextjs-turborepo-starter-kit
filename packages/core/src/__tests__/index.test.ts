import { describe, expect, it } from "vitest";
import { z } from "zod";

import { epochMs } from "../contracts/index";
import {
	AggregateRoot,
	bindInTransactionHandler,
	caughtErrorLogFields,
	CLOCK,
	ConcurrencyLimiter,
	DomainEvent,
	InFlightWork,
	InTransactionEventRegistry,
	MAX_LOGGED_RESPONSE_ISSUES,
	MissingResponseContractError,
	ResponseContractViolationError,
	TransactionalEventCollector,
	type InTransactionEventHandler,
} from "../index";

class OrderPlaced extends DomainEvent {
	public readonly eventName = "orders.OrderPlaced";

	public constructor(public readonly orderId: string) {
		super(epochMs(1_000));
	}
}

class OrderCancelled extends DomainEvent {
	public readonly eventName = "orders.OrderCancelled";

	public constructor() {
		super(epochMs(2_000));
	}
}

class Order extends AggregateRoot<OrderPlaced> {
	public place(orderId: string): void {
		this.record(new OrderPlaced(orderId));
	}
}

/** A promise and the function that settles it. */
function deferred(): { readonly promise: Promise<void>; readonly resolve: () => void } {
	let resolve = (): void => undefined;
	const promise = new Promise<void>((settle) => {
		resolve = settle;
	});
	return { promise, resolve };
}

describe("aggregates and domain events", () => {
	it("record events until the unit of work pulls them, once", () => {
		const order = new Order();
		order.place("o-1");
		order.place("o-2");
		expect(order.pullEvents().map((event) => [event.eventName, event.orderId, event.occurredAt])).toStrictEqual([
			["orders.OrderPlaced", "o-1", 1_000],
			["orders.OrderPlaced", "o-2", 1_000],
		]);
		expect(order.pullEvents()).toStrictEqual([]);
	});

	it("are collected per transaction, from aggregates or one by one, and taken in rounds", () => {
		const collector = new TransactionalEventCollector();
		const order = new Order();
		order.place("o-1");
		collector.collectFrom(order);
		collector.collect(new OrderCancelled());
		expect(collector.pendingCount()).toBe(2);
		expect(collector.take().map((event) => event.eventName)).toStrictEqual(["orders.OrderPlaced", "orders.OrderCancelled"]);
		expect(collector.pendingCount()).toBe(0);
	});
});

describe("in-transaction event handlers", () => {
	it("bind a handler to a scope factory, handling only the events it accepts", async () => {
		const handled: string[] = [];
		const handler: InTransactionEventHandler<OrderPlaced, string> = {
			accepts: (event: DomainEvent): event is OrderPlaced => event instanceof OrderPlaced,
			handle: (event: OrderPlaced, scope: string): Promise<void> => {
				handled.push(`${scope}:${event.orderId}`);
				return Promise.resolve();
			},
		};
		const bound = bindInTransactionHandler(handler, { create: (db: string): string => `scope(${db})` });
		const collector = new TransactionalEventCollector();

		expect(bound.accepts(new OrderPlaced("o-1"))).toBe(true);
		expect(bound.accepts(new OrderCancelled())).toBe(false);
		await bound.handle(new OrderPlaced("o-1"), "tx", collector);
		await bound.handle(new OrderCancelled(), "tx", collector);
		expect(handled).toStrictEqual(["scope(tx):o-1"]);
	});

	it("are registered in order, and a snapshot does not change when one is added later", () => {
		const registry = new InTransactionEventRegistry<string>();
		const first = { accepts: (): boolean => true, handle: (): Promise<void> => Promise.resolve() };
		registry.register(first);
		const snapshot = registry.snapshot();
		registry.register({ ...first });
		expect(snapshot).toHaveLength(1);
		expect(registry.snapshot()).toHaveLength(2);
	});
});

describe("ConcurrencyLimiter", () => {
	it("refuses a limit that is not a whole number of at least 1", () => {
		expect(() => new ConcurrencyLimiter(0)).toThrow(RangeError);
		expect(() => new ConcurrencyLimiter(1.5)).toThrow(RangeError);
	});

	it("runs at most `limit` tasks at once, the rest first in, first out, and frees a turn on failure too", async () => {
		const limiter = new ConcurrencyLimiter(1);
		const gate = deferred();
		const order: string[] = [];
		const first = limiter.run(async () => {
			await gate.promise;
			order.push("first");
			throw new Error("first failed");
		});
		const second = limiter.run(() => {
			order.push("second");
			return Promise.resolve("second done");
		});
		expect({ running: limiter.running, queued: limiter.queued, limit: limiter.limit }).toStrictEqual({ running: 1, queued: 1, limit: 1 });
		gate.resolve();
		await expect(first).rejects.toThrow("first failed");
		await expect(second).resolves.toBe("second done");
		expect(order).toStrictEqual(["first", "second"]);
		expect({ running: limiter.running, queued: limiter.queued }).toStrictEqual({ running: 0, queued: 0 });
	});
});

describe("InFlightWork", () => {
	it("tracks runs until they settle, hands each its own result or error, and settles only when none is left", async () => {
		const work = new InFlightWork();
		const gate = deferred();
		const succeeding = work.track(async () => {
			await gate.promise;
			return "ok";
		});
		const failing = work.track(() => Promise.reject(new Error("tick failed")));
		await expect(failing).rejects.toThrow("tick failed");
		expect(work.size).toBe(1);
		const settled = work.settled();
		gate.resolve();
		await settled;
		await expect(succeeding).resolves.toBe("ok");
		expect(work.size).toBe(0);
	});
});

describe("error helpers", () => {
	it("log a caught Error with its stack, and anything else as text", () => {
		const withStack = new Error("boom");
		expect(caughtErrorLogFields(withStack)).toStrictEqual({ error: "boom", stack: withStack.stack });
		const withoutStack = new Error("bare");
		Reflect.deleteProperty(withoutStack, "stack");
		expect(caughtErrorLogFields(withoutStack)).toStrictEqual({ error: "bare" });
		expect(caughtErrorLogFields(undefined)).toStrictEqual({ error: "undefined" });
		expect(caughtErrorLogFields(7)).toStrictEqual({ error: "7" });
		expect(caughtErrorLogFields({ a: 1 })).toStrictEqual({ error: '{"a":1}' });
	});

	it("name a response contract violation by route and failing paths, never the values, capped in length", () => {
		const schema = z.object({ id: z.string(), nested: z.object({ count: z.number() }) });
		const parsed = schema.safeParse({ id: 1, nested: { count: "secret" } });
		const violation = new ResponseContractViolationError("GET /orders", parsed.error ?? new z.ZodError([]));
		expect(violation.name).toBe("ResponseContractViolationError");
		expect(violation.route).toBe("GET /orders");
		expect(violation.issues).toHaveLength(2);
		expect(violation.message).toContain("nested.count");
		expect(violation.message).not.toContain("secret");

		const root = new ResponseContractViolationError("GET /x", z.string().safeParse(1).error ?? new z.ZodError([]));
		expect(root.issues.join()).toContain("root");

		const many = z.array(z.string()).safeParse(Array.from({ length: MAX_LOGGED_RESPONSE_ISSUES + 5 }, (_unused, index) => index));
		expect(new ResponseContractViolationError("GET /many", many.error ?? new z.ZodError([])).issues).toHaveLength(MAX_LOGGED_RESPONSE_ISSUES);
	});

	it("name a route without a response contract", () => {
		const error = new MissingResponseContractError("POST /orders");
		expect(error.name).toBe("MissingResponseContractError");
		expect(error.message).toContain("POST /orders");
		expect(CLOCK.description).toBe("CLOCK");
	});
});
