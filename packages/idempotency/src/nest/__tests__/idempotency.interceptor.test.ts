import "reflect-metadata";
import { Logger, type CallHandler } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { JsonValueSchema, type DataValue, type JsonValue } from "@kit/core/contracts";
import { firstValueFrom, of, Subject, throwError } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from "vitest";

import { IdempotencyKeyRequiredError, IdempotencyUnsupportedContentTypeError } from "../../errors";
import type { IdempotencyBeginResult, IdempotencyCompleteResult, IdempotencyHeldLease } from "../../ledger";
import {
	IdempotencyInterceptor,
	IdempotentRoute,
	type IdempotencyHttpPorts,
	type IdempotencyLedgerPort,
	type IdempotentHttpReply,
	type IdempotentHttpRequest,
} from "../index";

const KEY = "key-00000001";
const SCOPE = "user:u-1|org:-";
const REPLAY_CORRELATION_ID = "corr-replay";
const RESULT: DataValue = { success: true, data: { id: "thing-1" } };

/** A controller with no marker: the interceptor must not touch it. */
class PlainController {
	public create(): void {
		// Never called: the handler reference is only the metadata target.
	}
}

/** Marked (key optional). */
class MarkedController {
	public create(): void {
		// Metadata target only.
	}
}

/** Marked (key required). */
class RequiredController {
	public create(): void {
		// Metadata target only.
	}
}

IdempotentRoute()(MarkedController);
IdempotentRoute({ required: true })(RequiredController);

/** The ledger, scripted per test. */
class ScriptedLedger implements IdempotencyLedgerPort {
	public readonly begin: Mock<IdempotencyLedgerPort["begin"]> = vi.fn<IdempotencyLedgerPort["begin"]>();

	public readonly complete: Mock<IdempotencyLedgerPort["complete"]> = vi.fn<IdempotencyLedgerPort["complete"]>();

	public readonly release: Mock<IdempotencyLedgerPort["release"]> = vi.fn<IdempotencyLedgerPort["release"]>();
}

/** The result as JSON, when it is JSON (the test results are). */
function asJson(result: DataValue): JsonValue | null {
	const json = JsonValueSchema.safeParse(result);
	return json.success ? json.data : null;
}

/** The product's answers: a fixed scope, a correlation id, and the result as its own wire form. */
function ports(storable: (result: DataValue) => JsonValue | null = asJson): IdempotencyHttpPorts {
	return {
		scopeOf: (httpRequest: IdempotentHttpRequest, routeTemplate: string): string => `${SCOPE}|${httpRequest.method} ${routeTemplate}`,
		correlationId: (): string => "corr-1",
		replayCorrelationId: (): string => REPLAY_CORRELATION_ID,
		toStorableBody: storable,
	};
}

/** A held lease, and the spy on its lock's release. */
interface HeldLease {
	readonly held: IdempotencyHeldLease;
	readonly releaseLock: Mock<() => Promise<void>>;
}

function lease(): HeldLease {
	const releaseLock = vi.fn((): Promise<void> => Promise.resolve());
	return { held: { token: "lease-1", requestHash: "hash", lock: { release: releaseLock } }, releaseLock };
}

/** The route handler the metadata is looked up on (the markers sit on the controller classes). */
function routeHandler(): void {
	// Metadata target only: the interceptor never calls it.
}

function request(overrides: Partial<IdempotentHttpRequest> = {}): IdempotentHttpRequest {
	return {
		headers: { "idempotency-key": KEY, "content-type": "application/json" },
		method: "POST",
		url: "/things?x=1",
		body: { name: "a" },
		routeOptions: { url: "/things" },
		...overrides,
	};
}

interface RecordingReply extends IdempotentHttpReply {
	readonly headers: Map<string, string>;
}

function reply(): RecordingReply {
	const headers = new Map<string, string>();
	return {
		headers,
		header(name: string, value: string): object {
			headers.set(name, value);
			return this;
		},
	};
}

function run(
	interceptor: IdempotencyInterceptor,
	controller: new () => object,
	handler: CallHandler<DataValue>,
	req: IdempotentHttpRequest = request(),
	res: IdempotentHttpReply = reply(),
): Promise<DataValue> {
	const context = new ExecutionContextHost([req, res], controller, routeHandler);
	return firstValueFrom(interceptor.intercept(context, handler));
}

function handlerOf(result: DataValue): CallHandler<DataValue> & { readonly handle: Mock<CallHandler<DataValue>["handle"]> } {
	return { handle: vi.fn<CallHandler<DataValue>["handle"]>(() => of(result)) };
}

describe("IdempotencyInterceptor", () => {
	let ledger: ScriptedLedger;
	let errors: MockInstance<Logger["error"]>;

	beforeEach(() => {
		ledger = new ScriptedLedger();
		errors = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("passes an unmarked route straight through", async () => {
		const handler = handlerOf(RESULT);

		await expect(run(new IdempotencyInterceptor(new Reflector(), ledger, ports()), PlainController, handler)).resolves.toBe(RESULT);
		expect(ledger.begin).not.toHaveBeenCalled();
	});

	it("runs a marked route normally without a key, unless the key is required", async () => {
		const interceptor = new IdempotencyInterceptor(new Reflector(), ledger, ports());
		const noKey = request({ headers: {} });

		await expect(run(interceptor, MarkedController, handlerOf(RESULT), noKey)).resolves.toBe(RESULT);
		await expect(run(interceptor, RequiredController, handlerOf(RESULT), noKey)).rejects.toBeInstanceOf(IdempotencyKeyRequiredError);
		expect(ledger.begin).not.toHaveBeenCalled();
	});

	it("runs the first request under its lease, stores the wire body, and namespaces the key by the product's scope and route template", async () => {
		const { held, releaseLock } = lease();
		ledger.begin.mockResolvedValue({ kind: "acquired", lease: held } satisfies IdempotencyBeginResult);
		ledger.complete.mockResolvedValue("stored" satisfies IdempotencyCompleteResult);

		await expect(run(new IdempotencyInterceptor(new Reflector(), ledger, ports()), MarkedController, handlerOf(RESULT))).resolves.toBe(RESULT);

		expect(ledger.begin).toHaveBeenCalledWith(`${SCOPE}|POST /things`, KEY, expect.any(String));
		expect(ledger.complete).toHaveBeenCalledWith(`${SCOPE}|POST /things`, KEY, held, RESULT);
		expect(releaseLock).toHaveBeenCalled();
		expect(errors).not.toHaveBeenCalled();
	});

	it("uses the URL as the template when the router matched no route, and accepts a request without a body", async () => {
		ledger.begin.mockResolvedValue({ kind: "acquired", lease: lease().held });
		ledger.complete.mockResolvedValue("stored");

		const bare: IdempotentHttpRequest = { headers: { "idempotency-key": KEY }, method: "POST", url: "/things?x=1" };
		await run(new IdempotencyInterceptor(new Reflector(), ledger, ports()), MarkedController, handlerOf(RESULT), bare);
		await run(new IdempotencyInterceptor(new Reflector(), ledger, ports()), MarkedController, handlerOf(RESULT), request({ routeOptions: {}, body: null }));

		expect(ledger.begin).toHaveBeenNthCalledWith(1, `${SCOPE}|POST /things?x=1`, KEY, expect.any(String));
		expect(ledger.begin).toHaveBeenNthCalledWith(2, `${SCOPE}|POST /things?x=1`, KEY, expect.any(String));
	});

	it("refuses a body that is not JSON (415)", async () => {
		const notJson = request({ body: { count: 1n } });

		await expect(run(new IdempotencyInterceptor(new Reflector(), ledger, ports()), MarkedController, handlerOf(RESULT), notJson)).rejects.toBeInstanceOf(
			IdempotencyUnsupportedContentTypeError,
		);
	});

	it("logs a lost lease loudly but still answers with the real result", async () => {
		ledger.begin.mockResolvedValue({ kind: "acquired", lease: lease().held });
		ledger.complete.mockResolvedValue("lease_lost");

		await expect(run(new IdempotencyInterceptor(new Reflector(), ledger, ports()), MarkedController, handlerOf(RESULT))).resolves.toBe(RESULT);
		expect(errors).toHaveBeenCalledWith(expect.objectContaining({ event: "idempotency.lease_lost", correlationId: "corr-1" }));
	});

	it("never releases the key when storing fails after the handler succeeded, nor when the result has no wire form", async () => {
		ledger.begin.mockResolvedValue({ kind: "acquired", lease: lease().held });
		ledger.complete.mockRejectedValue(new Error("db down"));

		await expect(run(new IdempotencyInterceptor(new Reflector(), ledger, ports()), MarkedController, handlerOf(RESULT))).resolves.toBe(RESULT);
		await expect(
			run(
				new IdempotencyInterceptor(
					new Reflector(),
					ledger,
					ports((): null => null),
				),
				MarkedController,
				handlerOf(RESULT),
			),
		).resolves.toBe(RESULT);

		expect(ledger.release).not.toHaveBeenCalled();
		expect(errors).toHaveBeenCalledTimes(2);
		expect(errors).toHaveBeenCalledWith(expect.objectContaining({ event: "idempotency.store_failed" }));
	});

	it("releases the key after a handler failure and passes the original error on, even when the release fails", async () => {
		const failure = new Error("handler failed");
		const failing: CallHandler<DataValue> = { handle: () => throwError(() => failure) };
		ledger.begin.mockResolvedValue({ kind: "acquired", lease: lease().held });
		ledger.release.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error("db down"));
		const interceptor = new IdempotencyInterceptor(new Reflector(), ledger, ports());

		await expect(run(interceptor, MarkedController, failing)).rejects.toBe(failure);
		await expect(run(interceptor, MarkedController, failing)).rejects.toBe(failure);

		expect(ledger.release).toHaveBeenCalledTimes(2);
		expect(errors).toHaveBeenCalledWith(expect.objectContaining({ event: "idempotency.release_failed" }));
	});

	it("frees the key lock when the request is cancelled before the handler answers", () => {
		const { held, releaseLock } = lease();
		const pending = new Subject<DataValue>();
		ledger.begin.mockResolvedValue({ kind: "acquired", lease: held });
		const interceptor = new IdempotencyInterceptor(new Reflector(), ledger, ports());
		const context = new ExecutionContextHost([request(), reply()], MarkedController, routeHandler);

		return new Promise<void>((resolve): void => {
			const subscription = interceptor.intercept(context, { handle: () => pending }).subscribe();
			setImmediate((): void => {
				subscription.unsubscribe();
				expect(releaseLock).toHaveBeenCalled();
				resolve();
			});
		});
	});

	it("replays a stored envelope with this request's correlation id and a fresh timestamp, marked as replayed", async () => {
		const stored: JsonValue = { success: true, data: { id: "thing-1" }, meta: { correlationId: "corr-original", timestamp: 1 } };
		ledger.begin.mockResolvedValue({ kind: "replay", responseBody: stored });
		const handler = handlerOf(RESULT);
		const res = reply();

		const replayed = await run(new IdempotencyInterceptor(new Reflector(), ledger, ports()), MarkedController, handler, request(), res);

		expect(handler.handle).not.toHaveBeenCalled();
		expect(res.headers.get("Idempotent-Replayed")).toBe("true");
		expect(replayed).toMatchObject({ data: { id: "thing-1" }, meta: { correlationId: REPLAY_CORRELATION_ID } });
		expect(replayed).not.toMatchObject({ meta: { timestamp: 1 } });
	});

	it("replays a body without an envelope exactly as stored", async () => {
		ledger.begin.mockResolvedValue({ kind: "replay", responseBody: ["raw"] });

		await expect(run(new IdempotencyInterceptor(new Reflector(), ledger, ports()), MarkedController, handlerOf(RESULT))).resolves.toEqual(["raw"]);
	});
});

describe("IdempotentRoute", () => {
	it("records the key as optional by default and required on request", () => {
		const reflector = new Reflector();

		expect(reflector.get("kit:idempotent-options", MarkedController)).toEqual({ required: false });
		expect(reflector.get("kit:idempotent-options", RequiredController)).toEqual({ required: true });
	});
});
