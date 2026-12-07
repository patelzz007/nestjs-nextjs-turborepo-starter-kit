import { describe, expect, it } from "vitest";

import { singleQueryParam } from "../query-params";

describe("singleQueryParam", () => {
	it("answers the one value, trimmed", () => {
		expect(singleQueryParam({ token: "  abc  " }, "token")).toBe("abc");
	});

	it("answers null for a missing, repeated or blank value", () => {
		expect(singleQueryParam({}, "token")).toBeNull();
		expect(singleQueryParam({ token: undefined }, "token")).toBeNull();
		expect(singleQueryParam({ token: ["a", "b"] }, "token")).toBeNull();
		expect(singleQueryParam({ token: "   " }, "token")).toBeNull();
	});
});
