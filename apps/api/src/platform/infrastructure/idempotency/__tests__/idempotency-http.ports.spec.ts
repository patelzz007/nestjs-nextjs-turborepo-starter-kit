import { IdempotencyPrincipalRequiredError } from "@kit/idempotency";
import type { IdempotentHttpRequest } from "@kit/idempotency/nest";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

import { RequestContextService, type RequestPrincipal } from "../../context/request-context";
import { apiIdempotencyHttpPorts, toStorableIdempotentBody } from "../idempotency-http.ports";

// The API's answers to `@kit/idempotency/nest`'s interceptor. The interceptor's protocol is tested in the kit and,
// end to end over Fastify, in idempotency.spec.ts; this covers each port on its own.

const PRINCIPAL: RequestPrincipal = {
	userId: "user-1",
	impersonatorId: undefined,
	impersonationSessionId: undefined,
	authMethod: "SESSION_COOKIE",
	sessionId: undefined,
	identity: { email: "user@example.com", fullName: "Test User" },
};

/** A Fastify-shaped request: the kit's fields plus the raw request it wraps. */
interface RequestWithRaw extends IdempotentHttpRequest {
	readonly raw: { readonly headers: Record<string, string | undefined> };
}

function requestWithRaw(headers: Record<string, string | undefined>): RequestWithRaw {
	return { headers: {}, method: "POST", url: "/api/v1/things", raw: { headers } };
}

describe("toStorableIdempotentBody", () => {
	it("keeps a JSON body as it is", () => {
		expect(toStorableIdempotentBody({ id: "thing-1", tags: ["a"], count: 2, done: false, note: null })).toEqual({
			id: "thing-1",
			tags: ["a"],
			count: 2,
			done: false,
			note: null,
		});
	});

	it("drops undefined properties, as the wire form does", () => {
		expect(toStorableIdempotentBody({ id: "thing-1", missing: undefined })).toEqual({ id: "thing-1" });
	});

	it("is null for a value the wire cannot carry", () => {
		expect(toStorableIdempotentBody(Number.POSITIVE_INFINITY)).toBeNull();
	});
});

describe("apiIdempotencyHttpPorts", () => {
	it("names the scope from the verified request context, not from headers", () => {
		const requestContext = new RequestContextService();
		const ports = apiIdempotencyHttpPorts(requestContext);
		const scope: string = requestContext.run({ correlationId: "corr-1", ip: undefined, userAgent: undefined, edgeLocation: undefined }, () => {
			requestContext.bindPrincipal(PRINCIPAL);
			return ports.scopeOf({ headers: { "x-user-id": "someone-else" }, method: "POST", url: "/api/v1/things" }, "/api/v1/things");
		});
		expect(scope).toContain("user:user-1");
		expect(scope).not.toContain("someone-else");
	});

	it("refuses a scope when nobody is signed in", () => {
		const ports = apiIdempotencyHttpPorts(new RequestContextService());
		expect(() => ports.scopeOf({ headers: {}, method: "POST", url: "/x" }, "/x")).toThrow(IdempotencyPrincipalRequiredError);
	});

	it("reads the current correlation id, and none outside a request", () => {
		const requestContext = new RequestContextService();
		const ports = apiIdempotencyHttpPorts(requestContext);
		expect(ports.correlationId()).toBeUndefined();
		expect(requestContext.run({ correlationId: "corr-7", ip: undefined, userAgent: undefined, edgeLocation: undefined }, () => ports.correlationId())).toBe("corr-7");
	});

	it("stamps a replay with the request context's correlation id when one is bound", () => {
		const requestContext = new RequestContextService();
		const ports = apiIdempotencyHttpPorts(requestContext);
		const replayed: string = requestContext.run({ correlationId: "corr-9", ip: undefined, userAgent: undefined, edgeLocation: undefined }, () =>
			ports.replayCorrelationId(requestWithRaw({ "x-correlation-id": "from-header" })),
		);
		expect(replayed).toBe("corr-9");
	});

	it("outside a request, reads the raw request's id once and memoises it on that SAME raw object", () => {
		const ports = apiIdempotencyHttpPorts(new RequestContextService());
		const request: RequestWithRaw = requestWithRaw({});
		const first: string = ports.replayCorrelationId(request);
		// A copy of the outer request still wraps the same raw object, so the memo answers with the same id.
		expect(ports.replayCorrelationId({ ...request })).toBe(first);
		expect(ports.replayCorrelationId(requestWithRaw({}))).not.toBe(first);
	});

	it("uses a valid incoming correlation id from the raw request", () => {
		const ports = apiIdempotencyHttpPorts(new RequestContextService());
		expect(ports.replayCorrelationId(requestWithRaw({ "x-correlation-id": "corr-from-client" }))).toBe("corr-from-client");
	});

	it("refuses a request that does not wrap a raw header bag", () => {
		const ports = apiIdempotencyHttpPorts(new RequestContextService());
		expect(() => ports.replayCorrelationId({ headers: {}, method: "POST", url: "/x" })).toThrow(ZodError);
	});
});
