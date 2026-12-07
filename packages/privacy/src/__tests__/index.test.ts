import { describe, expect, it } from "vitest";

import { ACCOUNT_ERASURE_POLICIES, ACCOUNT_ERASURE_WITHHELD_PRIVILEGES, ERASURE_DATABASE_ROLE, PRIVACY_OPERATIONS } from "../index";

describe("the security the AccountErasure table travels with", () => {
	it("lets only privacy system operations write, the person read their own requests, and the erasure role read while it masks", () => {
		expect(ACCOUNT_ERASURE_POLICIES).toStrictEqual([
			{ name: "account_erasure_system_write", rule: "system" },
			{ name: "account_erasure_owner_read", rule: "ownerOrSystemRead", column: "userId" },
			{ name: "account_erasure_erasure_read", rule: "roleRead", to: ERASURE_DATABASE_ROLE },
		]);
	});

	it("never deletes a request: it is the evidence", () => {
		expect(ACCOUNT_ERASURE_WITHHELD_PRIVILEGES).toStrictEqual(["DELETE"]);
	});

	it("names the two system operations erasure runs as", () => {
		expect(PRIVACY_OPERATIONS).toStrictEqual({ request: "privacy.account.erasure.request", erase: "privacy.account.erase" });
	});
});
