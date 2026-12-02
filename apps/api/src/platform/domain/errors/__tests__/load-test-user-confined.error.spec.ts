import { describe, expect, it } from "vitest";

import { LoadTestUserConfinedError } from "../load-test-user-confined.error";

describe("LoadTestUserConfinedError", () => {
	it("names the load-test user it kept inside the Load Test tenant", () => {
		const error = new LoadTestUserConfinedError("lt-user-1");

		expect([error.name, error.code, error.userId]).toStrictEqual(["LoadTestUserConfinedError", "LOAD_TEST_USER_CONFINED", "lt-user-1"]);
		expect(error.message).toContain("only be a member of the Load Test tenant");
		expect(error.details).toStrictEqual({ userId: "lt-user-1" });
	});
});
