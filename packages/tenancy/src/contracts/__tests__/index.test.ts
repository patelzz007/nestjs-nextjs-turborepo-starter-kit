import { describe, expect, it } from "vitest";

import { TenancyModeSchema } from "../index";

describe("TenancyModeSchema", () => {
	it("accepts the two modes and nothing else", () => {
		expect(TenancyModeSchema.options).toEqual(["single", "multi"]);
		expect(TenancyModeSchema.safeParse("both").success).toBe(false);
	});
});
