import { IdempotencyPrincipalRequiredError } from "@kit/idempotency";
import { describe, expect, it } from "vitest";

import type { RequestContext, RequestPrincipal } from "../../context/request-context";
import { IDEMPOTENCY_SCOPE_MAX_LENGTH } from "../idempotency.constants";
import { buildRequestIdempotencyScope } from "../idempotency-request";

// Key parsing, canonical JSON, the request hash and the body rule are @kit/idempotency's (tested there). This covers
// how the API names a scope's principal and tenant from its verified request context.

/** A request context as AuthGuard / AuthorizationGuard / the API-key guards leave it. */
function contextWith(overrides: Partial<RequestContext>): RequestContext {
	return {
		correlationId: "corr-1",
		traceId: "corr-1",
		ip: undefined,
		userAgent: undefined,
		edgeLocation: undefined,
		principal: undefined,
		apiKey: undefined,
		tenant: { tenantId: undefined, locationId: undefined },
		systemOperations: [],
		receivedAtEpochMs: 0,
		supportAccessGrantId: undefined,
		isAuditRecorded: false,
		actor: undefined,
		...overrides,
	};
}

const USER_1: RequestPrincipal = {
	userId: "user-1",
	impersonatorId: undefined,
	impersonationSessionId: undefined,
	authMethod: "SESSION_COOKIE",
	sessionId: undefined,
	identity: { email: "user@example.com", fullName: "Test User" },
};

describe("buildRequestIdempotencyScope", () => {
	it("namespaces keys by principal, verified tenant and location, method and route template", () => {
		const scope: string = buildRequestIdempotencyScope(contextWith({ principal: USER_1, tenant: { tenantId: "org-a", locationId: "loc-1" } }), "post", "/api/v1/product");

		expect(scope).toBe("http:user:user-1|org:org-a:loc:loc-1|POST /api/v1/product");
		expect(buildRequestIdempotencyScope(contextWith({ principal: { ...USER_1, userId: "user-2" } }), "POST", "/api/v1/product")).not.toBe(
			buildRequestIdempotencyScope(contextWith({ principal: USER_1 }), "POST", "/api/v1/product"),
		);
	});

	it("never lets the same user replay one tenant's response in another tenant", () => {
		const orgA: string = buildRequestIdempotencyScope(contextWith({ principal: USER_1, tenant: { tenantId: "org-a", locationId: undefined } }), "POST", "/x");
		const orgB: string = buildRequestIdempotencyScope(contextWith({ principal: USER_1, tenant: { tenantId: "org-b", locationId: undefined } }), "POST", "/x");

		expect(orgA).not.toBe(orgB);
	});

	it("separates an impersonated session from the user's own session", () => {
		const own: string = buildRequestIdempotencyScope(contextWith({ principal: USER_1 }), "POST", "/x");
		const impersonated: string = buildRequestIdempotencyScope(contextWith({ principal: { ...USER_1, impersonatorId: "admin-1" } }), "POST", "/x");

		expect(impersonated).toBe("http:user:user-1:as:admin-1|org:-:loc:-|POST /x");
		expect(impersonated).not.toBe(own);
	});

	it("scopes API-key callers (POS) by key and the key's tenant", () => {
		expect(buildRequestIdempotencyScope(contextWith({ apiKey: { apiKeyId: "key-1", tenantId: "org-a", terminalId: "T-1", locationId: null } }), "POST", "/pos/checkout")).toBe(
			"http:key:key-1|org:org-a:loc:-|POST /pos/checkout",
		);
	});

	it("refuses an anonymous request (401)", () => {
		expect(() => buildRequestIdempotencyScope(contextWith({}), "POST", "/x")).toThrow(IdempotencyPrincipalRequiredError);
		expect(() => buildRequestIdempotencyScope(undefined, "POST", "/x")).toThrow(IdempotencyPrincipalRequiredError);
	});

	it("hashes over-long scopes to fit the column", () => {
		const scope: string = buildRequestIdempotencyScope(contextWith({ principal: USER_1 }), "POST", `/api/v1/${"x".repeat(300)}`);

		expect(scope.length).toBeLessThanOrEqual(IDEMPOTENCY_SCOPE_MAX_LENGTH);
		expect(scope).toMatch(/^http:sha256:[0-9a-f]{64}$/u);
	});
});
