import { describe, expect, it } from "vitest";

import * as kit from "../index";

describe("the package entry", () => {
	it("exposes redaction, the data policy, the error detail and the request-facts contract", () => {
		expect(kit.REDACTED).toBe("[REDACTED]");
		expect(kit.PII_MASK).toBe("[PII]");
		expect(kit.auditErrorDetail).toBeTypeOf("function");
		expect(kit.AuditErrorDetailSchema).toBeDefined();
	});
});
