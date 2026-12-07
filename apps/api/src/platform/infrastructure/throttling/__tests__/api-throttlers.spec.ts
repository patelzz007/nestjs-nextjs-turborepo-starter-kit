import { describe, expect, it } from "vitest";

import { API_THROTTLERS } from "../api-throttlers";

describe("API_THROTTLERS", () => {
	it("counts each throttler under its ADR 071 policy name", () => {
		expect(API_THROTTLERS.policyNameOf("preAuth")).toBe("PRE_AUTH");
		expect(API_THROTTLERS.policyNameOf("strict")).toBe("SECURITY_ROUTES");
		expect(API_THROTTLERS.policyNameOf("default")).toBe("AUTHENTICATED_ROUTES");
		expect(API_THROTTLERS.policyNameOf("webhook")).toBe("WEBHOOK");
	});

	it("tracks only the default throttler by principal; every other one by client IP", () => {
		expect(API_THROTTLERS.subjectKindOf("default")).toBe("principal");
		expect(API_THROTTLERS.subjectKindOf("preAuth")).toBe("ip");
		expect(API_THROTTLERS.subjectKindOf("strict")).toBe("ip");
		expect(API_THROTTLERS.subjectKindOf("webhook")).toBe("ip");
	});

	it("treats only preAuth and strict as security throttlers (fail closed, growing penalty)", () => {
		expect(API_THROTTLERS.isSecurity("preAuth")).toBe(true);
		expect(API_THROTTLERS.isSecurity("strict")).toBe(true);
		expect(API_THROTTLERS.isSecurity("default")).toBe(false);
		expect(API_THROTTLERS.isSecurity("webhook")).toBe(false);
	});
});
