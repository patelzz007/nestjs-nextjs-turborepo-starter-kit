import { describe, expect, it } from "vitest";

import { RATE_LIMITER } from "../index";

describe("the rate limiter port", () => {
	it("names its injection token after the port", () => {
		expect(RATE_LIMITER.description).toBe("RATE_LIMITER");
	});
});
