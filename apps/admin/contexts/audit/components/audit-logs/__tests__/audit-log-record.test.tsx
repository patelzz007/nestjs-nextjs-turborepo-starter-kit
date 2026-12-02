// @vitest-environment jsdom
// One audit record, every fact as recorded: a failed request with why it failed (its causes and where it was
// thrown, or that the reason predates the record), the actor and the impersonator, what the client claimed against
// what the API verified, the device and place, every header — and a sparse record, where each missing fact reads as
// such. `describeClaim` words each claim.
import { cleanup, render, screen, within } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { HttpAuditLogDetailSchema, type HttpAuditLogDetail } from "@workspace/shared";
import { afterEach, describe, expect, it } from "vitest";

import { AuditLogRecord, describeClaim } from "../audit-log-record";

const RECORD_ID = "0193f2c4-0000-7000-8000-0000000ee001";
const TENANT_ID = "0193f2c4-0000-7000-8000-0000000ee002";
const LOCATION_ID = "0193f2c4-0000-7000-8000-0000000ee003";
const OTHER_ID = "0193f2c4-0000-7000-8000-0000000ee004";

/** A request with nothing beyond what every request has. */
const SPARSE = {
	id: RECORD_ID,
	correlationId: "corr-1",
	occurredAt: 1_790_000_000_000,
	completedAt: 1_790_000_000_042,
	durationMs: 42,
	method: "GET",
	endpoint: "/api/v1/product",
	path: "/api/v1/product",
	outcome: "SUCCEEDED",
	responseStatus: 200,
	errorCode: null,
	authMethod: null,
	actor: null,
	impersonator: null,
	apiKeyId: null,
	terminalId: null,
	tenant: null,
	locationId: null,
	ipAddress: null,
	userAgent: null,
	browserName: null,
	browserVersion: null,
	osName: null,
	osVersion: null,
	deviceType: null,
	deviceModel: null,
	ipVersion: null,
	ipScope: null,
	geoCountry: null,
	geoRegion: null,
	geoCity: null,
	geoTimeZone: null,
	clientType: null,
	traceId: null,
	impersonationSessionId: null,
	supportAccessGrantId: null,
	sessionId: null,
	claimedTenantId: null,
	claimedLocationId: null,
	requestHeaders: null,
	errorDetail: null,
	httpVersion: null,
	host: null,
	origin: null,
	referer: null,
	acceptLanguage: null,
	requestContentType: null,
	requestBytes: null,
	idempotencyKey: null,
	requestParams: null,
	requestBody: null,
	responseBody: null,
	systemOperations: [],
	createdAt: 1_790_000_000_043,
};

function record(fields: Partial<HttpAuditLogDetail> = {}): HttpAuditLogDetail {
	return HttpAuditLogDetailSchema.parse({ ...SPARSE, ...fields });
}

/** The value of the field labelled `label` (the last one, when two sections share a label). */
function field(label: string): HTMLElement {
	const term = screen.getAllByText(label, { selector: "dt" }).at(-1);
	const value = term?.nextElementSibling;
	if (!(value instanceof HTMLElement)) {
		throw new Error(`No field ${label}`);
	}
	return value;
}

afterEach((): void => {
	cleanup();
});

describe("describeClaim", () => {
	it("words a claim against what was verified", () => {
		expect(describeClaim(null, TENANT_ID, "tenant")).toBeNull();
		expect(describeClaim(TENANT_ID, null, "tenant")).toBe("not verified: the API resolved no tenant");
		expect(describeClaim(TENANT_ID, TENANT_ID, "tenant")).toBe("matches the verified tenant");
		expect(describeClaim(OTHER_ID, TENANT_ID, "tenant")).toBe("differs from the verified tenant");
	});
});

describe("AuditLogRecord", () => {
	it("says why a request failed: its causes and where it was thrown", () => {
		render(
			<AuditLogRecord
				layout="page"
				record={record({
					outcome: "FAILED",
					responseStatus: 500,
					errorCode: "INTERNAL_ERROR",
					errorDetail: {
						type: "PrismaClientKnownRequestError",
						code: "P2025",
						message: "",
						causes: [{ type: "TypeError", code: null, message: "Cannot read properties of undefined" }],
						stack: ["at Handler.execute (src/handler.ts:42:13)"],
					},
				})}
			/>,
			{ wrapper: ClientTestProviders },
		);

		const reason = screen.getByRole("region", { name: "Why it failed" });
		expect(within(reason).getByText("PrismaClientKnownRequestError [P2025]")).toBeTruthy();
		expect(within(reason).getByText("No message.")).toBeTruthy();
		expect(within(reason).getByText("TypeError")).toBeTruthy();
		expect(within(reason).getByText("at Handler.execute (src/handler.ts:42:13)")).toBeTruthy();
		expect(within(reason).getByText("INTERNAL_ERROR")).toBeTruthy();
	});

	it("shows a failure's own message, with no causes or stack when none were recorded", () => {
		render(
			<AuditLogRecord
				layout="page"
				record={record({
					outcome: "FAILED",
					responseStatus: 409,
					errorCode: "CONFLICT",
					errorDetail: { type: "ConflictException", code: null, message: "The row changed under you", causes: [], stack: [] },
				})}
			/>,
			{ wrapper: ClientTestProviders },
		);

		const reason = screen.getByRole("region", { name: "Why it failed" });
		expect(within(reason).getByText("The row changed under you")).toBeTruthy();
		expect(within(reason).queryByText("Where it was thrown")).toBeNull();
		expect(within(reason).queryByText(/Caused by/u)).toBeNull();
	});

	it("says when a failure's reason predates the record, and when the caller was told only that it failed", () => {
		render(<AuditLogRecord layout="drawer" record={record({ outcome: "FAILED", responseStatus: 503 })} />, { wrapper: ClientTestProviders });

		const reason = screen.getByRole("region", { name: "Why it failed" });
		expect(within(reason).getByText(/that it failed/u)).toBeTruthy();
		expect(within(reason).getByText("Not recorded: this record was written before failure reasons were kept.")).toBeTruthy();
	});

	it("shows who acted, who was impersonating, and each claim against the verified scope", () => {
		render(
			<AuditLogRecord
				layout="page"
				record={record({
					actor: { id: OTHER_ID, email: null, fullName: null },
					impersonator: { id: TENANT_ID, email: "root@example.com", fullName: "Root" },
					tenant: { id: TENANT_ID, name: null },
					locationId: LOCATION_ID,
					claimedTenantId: TENANT_ID,
					claimedLocationId: OTHER_ID,
					systemOperations: ["http.idempotency", "outbox.publish"],
				})}
			/>,
			{ wrapper: ClientTestProviders },
		);

		expect(within(field("Actor")).getByText("Unknown user")).toBeTruthy();
		expect(within(field("Impersonated by")).getByText("root@example.com")).toBeTruthy();
		expect(within(field("Tenant")).getByRole("link").textContent).toBe(TENANT_ID);
		expect(within(field("X-Tenant-Id (claimed)")).getByText("matches the verified tenant")).toBeTruthy();
		expect(within(field("X-Location-Id (claimed)")).getByText("differs from the verified location")).toBeTruthy();
		expect(field("RLS bypasses (system operations)").textContent).toBe("http.idempotency, outbox.publish");
	});

	it("names the device, the address and the place, with every header as sent", () => {
		render(
			<AuditLogRecord
				layout="page"
				record={record({
					deviceType: "MOBILE",
					ipAddress: "203.0.113.24",
					ipVersion: 4,
					ipScope: "DOCUMENTATION",
					geoCountry: "MY",
					geoRegion: "Selangor",
					geoCity: "Shah Alam",
					requestBytes: 48,
					requestHeaders: { accept: "application/json", authorization: "[REDACTED]" },
				})}
			/>,
			{ wrapper: ClientTestProviders },
		);

		expect(within(field("IP address")).getByText("IPv4")).toBeTruthy();
		expect(field("Location").textContent).toMatch(/Malaysia · Shah Alam, Selangor$/u);
		expect(field("Request size").textContent).toBe("48 bytes");
		expect(screen.getByText("authorization")).toBeTruthy();
	});

	it("places a record with only a city, or only a country", () => {
		render(<AuditLogRecord layout="page" record={record({ geoCity: "Shah Alam" })} />, { wrapper: ClientTestProviders });
		expect(field("Location").textContent).toBe("Shah Alam");
		cleanup();

		render(<AuditLogRecord layout="page" record={record({ geoCountry: "MY", ipAddress: "203.0.113.24" })} />, { wrapper: ClientTestProviders });
		expect(field("Location").textContent).toMatch(/Malaysia$/u);
		expect(within(field("IP address")).queryByText(/IPv/u)).toBeNull();
	});

	it("names a country with no flag (Cloudflare's T1 for Tor) by its code alone", () => {
		render(<AuditLogRecord layout="page" record={record({ geoCountry: "T1" })} />, { wrapper: ClientTestProviders });

		expect(field("Location").textContent).toBe("T1");
	});

	it("reads every missing fact of a sparse record as not recorded, and an empty header list as none", () => {
		render(<AuditLogRecord layout="drawer" record={record()} />, { wrapper: ClientTestProviders });
		expect(screen.queryByRole("region", { name: "Why it failed" })).toBeNull();
		expect(field("X-Tenant-Id (claimed)").textContent).toBe("Not sent");
		expect(field("RLS bypasses (system operations)").textContent).toBe("None");
		expect(screen.getByText("Not recorded: this record was written before headers were kept.")).toBeTruthy();
		cleanup();

		render(<AuditLogRecord layout="drawer" record={record({ requestHeaders: {} })} />, { wrapper: ClientTestProviders });
		expect(screen.getByText("No headers.")).toBeTruthy();
	});
});
