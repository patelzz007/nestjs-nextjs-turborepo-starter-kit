import { describe, expect, it } from "vitest";
import { z } from "zod";

import { buildMerchantSubmittedKybFields } from "../../lib/merchant-kyb";
import { epochMs, nowEpochMs } from "../../schemas/api/common";
import { ApiVersionManifestSchema } from "../../schemas/api/version";
import { contractPathParam } from "../path-param";
import { API_VERSION, apiDocsPath, apiPath, sunsetHeaderValue } from "../versioning";

describe("sunsetHeaderValue", () => {
	it("writes the instant as the HTTP-date RFC 8594's Sunset header requires", () => {
		expect(sunsetHeaderValue(epochMs(Date.UTC(2026, 9, 18)))).toBe("Sun, 18 Oct 2026 00:00:00 GMT");
	});
});

describe("ApiVersionManifestSchema", () => {
	it("carries a deprecated version's sunset as epoch milliseconds, never a date string", () => {
		const manifest = {
			current: API_VERSION,
			default: API_VERSION,
			supported: [{ version: API_VERSION, sunsetAt: Date.UTC(2026, 9, 18) }],
			docs: "/v1/docs",
			prefix: "/api/v1",
		};

		expect(ApiVersionManifestSchema.safeParse(manifest).success).toBe(true);
		expect(ApiVersionManifestSchema.safeParse({ ...manifest, supported: [{ version: API_VERSION, sunsetAt: "2026-10-18" }] }).success).toBe(false);
	});
});

describe("apiPath and apiDocsPath", () => {
	it("prefix a route with the current version or a given one, and name the version's Swagger UI", () => {
		expect(apiPath("/auth")).toBe(`/api/${API_VERSION}/auth`);
		expect(apiPath("/auth", API_VERSION)).toBe(`/api/${API_VERSION}/auth`);
		expect(apiDocsPath()).toBe(`/${API_VERSION}/docs`);
		expect(apiDocsPath(API_VERSION)).toBe(`/${API_VERSION}/docs`);
	});
});

describe("contractPathParam", () => {
	it("hands back the field's own validator", () => {
		const input = z.object({ id: z.uuid() });
		expect(contractPathParam(input, "id")).toBe(input.shape.id);
	});
});

describe("nowEpochMs and buildMerchantSubmittedKybFields", () => {
	it("stamps the submitted KYB fields, trimmed, with the time now", () => {
		const before = nowEpochMs();
		const fields = buildMerchantSubmittedKybFields({ legalName: "Brew Bean Sdn Bhd", registrationNo: " 123 ", taxId: " T-9 ", documentType: " SSM " });
		expect(fields).toMatchObject({ registrationNo: "123", taxId: "T-9", documentType: "SSM" });
		expect(Number(fields.submittedAt)).toBeGreaterThanOrEqual(before);
	});
});
