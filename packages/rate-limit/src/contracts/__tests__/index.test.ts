import { describe, expect, it } from "vitest";

import { RateLimitAlgorithmSchema, RateLimitSubjectKindSchema } from "../index";

describe("the rate limit contracts", () => {
	it("name every counting algorithm and every subject a policy can count", () => {
		expect(RateLimitAlgorithmSchema.options).toStrictEqual(["sliding-window", "token-bucket", "concurrency"]);
		expect(RateLimitSubjectKindSchema.options).toStrictEqual(["ip", "principal", "tenant", "apiKey", "destination"]);
		expect(RateLimitSubjectKindSchema.safeParse("email").success).toBe(false);
	});
});
