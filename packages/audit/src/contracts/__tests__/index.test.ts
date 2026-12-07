import { describe, expect, it } from "vitest";

import { AUDIT_REQUEST_HEADER_VALUE_MAX_LENGTH, AuditErrorDetailSchema, AuditRequestHeadersSchema } from "../index";

describe("the request-facts contract", () => {
	it("bounds recorded headers", () => {
		expect(AuditRequestHeadersSchema.safeParse({ accept: "application/json" }).success).toBe(true);
		expect(AuditRequestHeadersSchema.safeParse({ accept: "x".repeat(AUDIT_REQUEST_HEADER_VALUE_MAX_LENGTH + 1) }).success).toBe(false);
	});

	it("parses an error detail with its causes and stack", () => {
		const detail = { type: "Error", message: "boom", code: null, causes: [{ type: "Error", message: "root", code: "E1" }], stack: ["at fn (src/a.ts:1:1)"] };

		expect(AuditErrorDetailSchema.parse(detail)).toStrictEqual(detail);
	});
});
