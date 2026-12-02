import { AUDIT_REQUEST_HEADER_NAME_MAX_LENGTH, AUDIT_REQUEST_HEADER_VALUE_MAX_LENGTH, AUDIT_TRUNCATION_MARK } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { captureFastifyRequest } from "../../../../../e2e/support/fastify-request";
import type { RequestContext, RequestPrincipal } from "../../context/request-context";
import { REDACTED } from "../../nest-logging/redaction";
import { AUDIT_PAYLOAD_MAX_BYTES, PII_MASK } from "../audit-data-policy";
import { auditRequestHeaders, buildHttpAuditEntry, defaultSuccessStatus, isAuditedRoute, toAuditPayload, toWireJson, UNMATCHED_ENDPOINT } from "../http-audit-entry";

/** Digits of a whole number far past the largest double (about 1.8e308), which becomes Infinity as a number. */
const BEYOND_DOUBLE_DIGITS = 400;
const RECEIVED_AT = 1_790_812_800_000;
const COMPLETED_AT = RECEIVED_AT + 25;

function context(overrides: Partial<RequestContext> = {}): RequestContext {
	return {
		correlationId: "corr-audit-1",
		traceId: "corr-audit-1",
		ip: "203.0.113.9",
		userAgent: "vitest-agent",
		edgeLocation: undefined,
		principal: {
			userId: "user-1",
			impersonatorId: "admin-9",
			impersonationSessionId: "imp-session-3",
			authMethod: "SESSION_COOKIE",
			sessionId: "device-session-7",
			identity: { email: "user@example.com", fullName: "Test User" },
		},
		apiKey: undefined,
		tenant: { tenantId: "org-1", locationId: "loc-1" },
		systemOperations: ["geo.reference_data.write"],
		receivedAtEpochMs: RECEIVED_AT,
		supportAccessGrantId: undefined,
		isAuditRecorded: false,
		actor: undefined,
		...overrides,
	};
}

describe("isAuditedRoute / defaultSuccessStatus", () => {
	it("audits every request, reads and unmatched routes included", () => {
		expect(["/api/v1/geo/stats", "/api/v1/product", "/health/deep", "/", undefined].map(isAuditedRoute)).toEqual([true, true, true, true, true]);
		expect(UNMATCHED_ENDPOINT).toBe("(unmatched)");
	});

	it("exempts only the automated health probes", () => {
		expect(["/health/live", "/health/ready", "/health/ping", "/health"].map(isAuditedRoute)).toEqual([false, false, false, false]);
	});

	it("mirrors Nest's default status (201 for POST, 200 otherwise)", () => {
		expect(defaultSuccessStatus("post")).toBe(201);
		expect(defaultSuccessStatus("PATCH")).toBe(200);
	});
});

describe("toAuditPayload", () => {
	it("redacts secrets at any depth and masks personal data", () => {
		expect(
			toAuditPayload({
				email: "jane.doe@example.com",
				password: "hunter2",
				profile: { fullName: "Jane Doe", phone: "+60123456789", nested: [{ refreshToken: "t" }] },
				name: "Mug",
			}),
		).toEqual({
			email: "j***@example.com",
			password: REDACTED,
			profile: { fullName: PII_MASK, phone: PII_MASK, nested: [{ refreshToken: REDACTED }] },
			name: "Mug",
		});
	});

	it("redacts the session tokens of a mobile (body transport) login response and keeps the rest", () => {
		expect(toAuditPayload({ user: { id: "user-1" }, tokenTransport: "body", accessToken: "a.b.c", refreshToken: "d.e.f" })).toEqual({
			user: { id: "user-1" },
			tokenTransport: "body",
			accessToken: REDACTED,
			refreshToken: REDACTED,
		});
	});

	it("redacts the refresh token a mobile client sends in a refresh / logout request body", () => {
		expect(toAuditPayload({ refreshToken: "d.e.f" })).toEqual({ refreshToken: REDACTED });
	});

	it("masks a non-email value in an email field completely", () => {
		expect(toAuditPayload({ email: "not-an-email" })).toEqual({ email: PII_MASK });
	});

	it("replaces an oversized payload with a truncation marker instead of cutting it mid-structure", () => {
		const big = { blob: "x".repeat(AUDIT_PAYLOAD_MAX_BYTES) };

		const marker = toAuditPayload(big);
		const bytes: number = Buffer.byteLength(JSON.stringify(big), "utf8");

		expect(marker).toEqual({ truncated: true, originalBytes: bytes });
	});

	it("keeps null as SQL NULL", () => {
		expect(toAuditPayload(null)).toBeNull();
	});
});

describe("toWireJson", () => {
	it("converts the pre-serialization form exactly like the response hook (bigint → number)", () => {
		expect(toWireJson({ count: BigInt(7), list: [BigInt(1)] })).toEqual({ count: 7, list: [1] });
		expect(toWireJson(undefined)).toBeNull();
	});

	it("stores no body for a result that has no JSON form: a symbol, or a bigint beyond a double's range", () => {
		expect(toWireJson(Symbol("handle"))).toBeNull();
		expect(toWireJson({ total: BigInt(`1${"0".repeat(BEYOND_DOUBLE_DIGITS)}`) })).toBeNull();
	});
});

describe("buildHttpAuditEntry — request shapes", () => {
	it("marks a body sent without a content type, and stores parameters that are absent as empty and ones with no JSON form as null", async () => {
		const request = await captureFastifyRequest({ headers: {} });
		request.headers["content-type"] = undefined;
		request.params = undefined;
		request.query = { since: BigInt(1) };

		const entry = buildHttpAuditEntry(request, context(), { outcome: "SUCCEEDED", status: 201, responseBody: undefined }, COMPLETED_AT);

		expect(entry.requestBody).toStrictEqual({ omitted: "non-JSON body", contentType: null });
		expect(entry.requestParams).toStrictEqual({ params: {}, query: null });
	});

	it("records an actor whose credential carried no full name", async () => {
		const request = await captureFastifyRequest({ headers: {} });
		const principal: RequestPrincipal = {
			userId: "user-2",
			impersonatorId: undefined,
			impersonationSessionId: undefined,
			authMethod: "SESSION_COOKIE",
			sessionId: undefined,
			identity: { email: "anon@example.com", fullName: undefined },
		};
		request.params = { id: BigInt(1) };
		request.query = undefined;

		const entry = buildHttpAuditEntry(request, context({ principal }), { outcome: "SUCCEEDED", status: 201, responseBody: undefined }, COMPLETED_AT);

		expect(entry.requestParams).toStrictEqual({ params: null, query: {} });
		expect(entry.actorIdentity).toStrictEqual({ email: "anon@example.com", fullName: null });
	});
});

describe("buildHttpAuditEntry", () => {
	it("builds a complete row from the request and the VERIFIED request context", async () => {
		const payload: string = JSON.stringify({ name: "Mug", password: "secret" });
		const request = await captureFastifyRequest({
			headers: {
				"content-type": "application/json",
				"x-tenant-id": "org-forged",
				"x-client-type": "admin",
				origin: "https://admin.example.com",
				referer: "https://admin.example.com/catalog/products/new",
				"accept-language": "en-GB,en;q=0.9",
				"idempotency-key": "create-mug-0001",
			},
			payload,
		});

		const entry = buildHttpAuditEntry(request, context(), { outcome: "SUCCEEDED", status: 201, responseBody: { id: "p-1", token: "abc" } }, COMPLETED_AT);

		expect(entry).toEqual({
			correlationId: "corr-audit-1",
			traceId: "corr-audit-1",
			occurredAt: RECEIVED_AT,
			completedAt: COMPLETED_AT,
			method: "POST",
			endpoint: "/capture",
			path: "/capture",
			outcome: "SUCCEEDED",
			responseStatus: 201,
			errorCode: null,
			actorUserId: "user-1",
			impersonatorUserId: "admin-9",
			impersonationSessionId: "imp-session-3",
			supportAccessGrantId: null,
			sessionId: "device-session-7",
			authMethod: "SESSION_COOKIE",
			apiKeyId: null,
			terminalId: null,
			tenantId: "org-1",
			locationId: "loc-1",
			// The forged header is recorded as a claim; the verified tenant above is untouched by it.
			claimedTenantId: "org-forged",
			claimedLocationId: null,
			ipAddress: "203.0.113.9",
			userAgent: "vitest-agent",
			browserName: null,
			browserVersion: null,
			osName: null,
			osVersion: null,
			deviceType: "UNKNOWN",
			deviceModel: null,
			ipVersion: 4,
			ipScope: "DOCUMENTATION",
			geoCountry: null,
			geoRegion: null,
			geoCity: null,
			geoTimeZone: null,
			clientType: "admin",
			httpVersion: "1.1",
			host: "localhost:80",
			origin: "https://admin.example.com",
			referer: "https://admin.example.com/catalog/products/new",
			acceptLanguage: "en-GB,en;q=0.9",
			requestContentType: "application/json",
			requestBytes: Buffer.byteLength(payload, "utf8"),
			idempotencyKey: "create-mug-0001",
			requestHeaders: {
				"accept-language": "en-GB,en;q=0.9",
				"content-length": String(Buffer.byteLength(payload, "utf8")),
				"content-type": "application/json",
				host: "localhost:80",
				"idempotency-key": "create-mug-0001",
				origin: "https://admin.example.com",
				referer: "https://admin.example.com/catalog/products/new",
				"user-agent": "lightMyRequest",
				"x-client-type": "admin",
				"x-tenant-id": "org-forged",
			},
			requestParams: { params: {}, query: {} },
			requestBody: { name: "Mug", password: REDACTED },
			responseBody: { id: "p-1", token: REDACTED },
			errorDetail: null,
			systemOperations: ["geo.reference_data.write"],
			actorIdentity: { email: "user@example.com", fullName: "Test User" },
		});
	});

	it("records an API-key caller and its tenant when no user principal exists", async () => {
		const request = await captureFastifyRequest({ headers: {} });

		const entry = buildHttpAuditEntry(
			request,
			context({
				principal: undefined,
				tenant: { tenantId: undefined, locationId: undefined },
				apiKey: { apiKeyId: "key-1", tenantId: "org-pos", terminalId: "T-1", locationId: null },
			}),
			{ outcome: "FAILED", status: 409, errorCode: "CONFLICT", responseBody: { success: false }, cause: new Error("conflict") },
			COMPLETED_AT,
		);

		expect(entry).toMatchObject({
			actorUserId: null,
			authMethod: "API_KEY",
			impersonationSessionId: null,
			supportAccessGrantId: null,
			apiKeyId: "key-1",
			terminalId: "T-1",
			tenantId: "org-pos",
			outcome: "FAILED",
			errorCode: "CONFLICT",
			requestBody: {},
		});
	});

	it("never stores a non-JSON body, only a marker naming its content type", async () => {
		const request = await captureFastifyRequest({ headers: { "content-type": "text/plain" }, payload: "raw text" });

		const entry = buildHttpAuditEntry(request, context(), { outcome: "SUCCEEDED", status: 201, responseBody: undefined }, COMPLETED_AT);

		expect(entry.requestBody).toEqual({ omitted: "non-JSON body", contentType: "text/plain" });
		expect(entry.responseBody).toBeNull();
	});

	it("records an anonymous request with no auth method and no browser headers", async () => {
		const request = await captureFastifyRequest({ headers: {} });

		const entry = buildHttpAuditEntry(
			request,
			context({ principal: undefined }),
			{ outcome: "FAILED", status: 401, errorCode: "UNAUTHORIZED", responseBody: null, cause: new Error("unauthorized") },
			COMPLETED_AT,
		);

		expect(entry).toMatchObject({
			actorUserId: null,
			authMethod: null,
			impersonationSessionId: null,
			supportAccessGrantId: null,
			clientType: null,
			origin: null,
			referer: null,
			acceptLanguage: null,
			idempotencyKey: null,
			requestContentType: "application/json",
		});
	});

	it("records the credential a user principal authenticated with", async () => {
		const request = await captureFastifyRequest({ headers: {} });
		const principal: Omit<RequestPrincipal, "authMethod"> = {
			userId: "user-1",
			impersonatorId: undefined,
			impersonationSessionId: undefined,
			sessionId: undefined,
			identity: { email: "user@example.com", fullName: "Test User" },
		};

		const bearer = buildHttpAuditEntry(
			request,
			context({ principal: { ...principal, authMethod: "BEARER_TOKEN" } }),
			{ outcome: "SUCCEEDED", status: 200, responseBody: undefined },
			COMPLETED_AT,
		);
		const refresh = buildHttpAuditEntry(
			request,
			context({ principal: { ...principal, authMethod: "REFRESH_COOKIE" } }),
			{ outcome: "SUCCEEDED", status: 200, responseBody: undefined },
			COMPLETED_AT,
		);

		expect(bearer.authMethod).toBe("BEARER_TOKEN");
		expect(refresh.authMethod).toBe("REFRESH_COOKIE");
	});

	it("describes the device, the address and the CDN edge location", async () => {
		const request = await captureFastifyRequest({ headers: {} });
		const chromeOnMac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";

		const entry = buildHttpAuditEntry(
			request,
			context({
				userAgent: chromeOnMac,
				ip: "::ffff:10.1.2.3",
				edgeLocation: { country: "MY", region: "Selangor", city: "Shah Alam", timeZone: "Asia/Kuala_Lumpur" },
			}),
			{ outcome: "SUCCEEDED", status: 200, responseBody: undefined },
			COMPLETED_AT,
		);

		expect(entry).toMatchObject({
			browserName: "Chrome",
			browserVersion: "129.0.0.0",
			osName: "macOS",
			osVersion: "10.15.7",
			deviceType: "DESKTOP",
			ipVersion: 4,
			ipScope: "PRIVATE",
			geoCountry: "MY",
			geoRegion: "Selangor",
			geoCity: "Shah Alam",
			geoTimeZone: "Asia/Kuala_Lumpur",
		});
	});

	it("leaves the device and network columns empty when the request carried neither", async () => {
		const request = await captureFastifyRequest({ headers: {} });

		const entry = buildHttpAuditEntry(request, context({ userAgent: undefined, ip: undefined }), { outcome: "SUCCEEDED", status: 200, responseBody: undefined }, COMPLETED_AT);

		expect(entry).toMatchObject({ deviceType: null, browserName: null, ipVersion: null, ipScope: null });
	});

	it("redacts sensitive query parameters in the Referer exactly like in the path", async () => {
		const request = await captureFastifyRequest({ headers: { referer: "https://admin.example.com/auth/reset-password?token=abc123&step=2" } });

		const entry = buildHttpAuditEntry(request, context(), { outcome: "SUCCEEDED", status: 201, responseBody: undefined }, COMPLETED_AT);

		expect(entry.referer).toBe(`https://admin.example.com/auth/reset-password?token=${REDACTED}&step=2`);
	});

	it("bounds every free-text header to its column", async () => {
		const request = await captureFastifyRequest({ headers: { "x-client-type": "x".repeat(100), "accept-language": "y".repeat(1_000) } });

		const entry = buildHttpAuditEntry(request, context(), { outcome: "SUCCEEDED", status: 201, responseBody: undefined }, COMPLETED_AT);

		expect(entry.clientType).toHaveLength(32);
		expect(entry.acceptLanguage).toHaveLength(256);
	});
});

describe("auditRequestHeaders", () => {
	it("keeps every header by lower-cased name, sorted, and joins repeated values", () => {
		expect(auditRequestHeaders({ "x-tenant-id": "t-1", accept: "application/json", "x-forwarded-for": ["198.51.100.1", "10.0.0.2"] })).toEqual({
			accept: "application/json",
			"x-forwarded-for": "198.51.100.1, 10.0.0.2",
			"x-tenant-id": "t-1",
		});
	});

	it("keeps a header sent with capitals under its lower-cased name, skips an absent one, and cuts an overlong name or value", () => {
		const longName = `x-${"n".repeat(AUDIT_REQUEST_HEADER_NAME_MAX_LENGTH)}`;
		const longValue = "v".repeat(AUDIT_REQUEST_HEADER_VALUE_MAX_LENGTH + 1);

		const stored = auditRequestHeaders({ "X-Request-Source": "kiosk", "x-absent": undefined, [longName]: longValue });

		expect(stored["x-request-source"]).toBe("kiosk");
		expect(Object.keys(stored)).toHaveLength(2);
		const [, cutEntry] = Object.entries(stored).toSorted(([left], [right]) => right.localeCompare(left));
		const [cutName = "", cutValue = ""] = cutEntry ?? [];
		expect(cutName).toHaveLength(AUDIT_REQUEST_HEADER_NAME_MAX_LENGTH);
		expect(cutName.endsWith(AUDIT_TRUNCATION_MARK)).toBe(true);
		expect(cutValue).toHaveLength(AUDIT_REQUEST_HEADER_VALUE_MAX_LENGTH);
		expect(cutValue.endsWith(AUDIT_TRUNCATION_MARK)).toBe(true);
	});

	it("redacts a cookie header that names no cookie", () => {
		expect(auditRequestHeaders({ cookie: "; =orphan" })).toStrictEqual({ cookie: REDACTED });
	});

	it("never keeps a credential: Authorization and X-Api-Key are redacted, a cookie keeps its names only", () => {
		expect(auditRequestHeaders({ authorization: "Bearer abc", "x-api-key": "sk_live", cookie: "admin_access_token=jwt; theme=dark" })).toEqual({
			authorization: REDACTED,
			cookie: `${REDACTED} (admin_access_token, theme)`,
			"x-api-key": REDACTED,
		});
	});
});

describe("buildHttpAuditEntry — debugging detail", () => {
	it("records the X-Tenant-Id / X-Location-Id the client claimed next to the tenant the API verified", async () => {
		const request = await captureFastifyRequest({ headers: { "x-tenant-id": "org-1", "x-location-id": "loc-9" } });

		const entry = buildHttpAuditEntry(request, context(), { outcome: "SUCCEEDED", status: 200, responseBody: undefined }, COMPLETED_AT);

		expect(entry).toMatchObject({ tenantId: "org-1", claimedTenantId: "org-1", locationId: "loc-1", claimedLocationId: "loc-9" });
	});

	it("records the cause of a server fault with its stack, and of a refusal without one", async () => {
		const request = await captureFastifyRequest({ headers: {} });
		const fault = buildHttpAuditEntry(
			request,
			context(),
			{ outcome: "FAILED", status: 500, errorCode: "INTERNAL_ERROR", responseBody: null, cause: new TypeError("x is undefined") },
			COMPLETED_AT,
		);
		const refusal = buildHttpAuditEntry(
			request,
			context(),
			{ outcome: "FAILED", status: 403, errorCode: "FORBIDDEN", responseBody: null, cause: new Error("Missing permission") },
			COMPLETED_AT,
		);

		expect(fault.errorDetail).toMatchObject({ type: "TypeError", message: "x is undefined" });
		expect(fault.errorDetail?.stack.length).toBeGreaterThan(0);
		expect(refusal.errorDetail).toEqual({ type: "Error", message: "Missing permission", code: null, causes: [], stack: [] });
	});
});
