import { describe, expect, it } from "vitest";

import { RbacTargetUserNotFoundError, RoleNotFoundError } from "../errors/authorization.errors";

describe("authorization domain errors", () => {
	it("a missing role and a missing target user are both not-found, naming what was looked for", () => {
		const role = new RoleNotFoundError("role-1");
		const user = new RbacTargetUserNotFoundError("user-1");

		expect([role.name, role.code, role.message]).toStrictEqual(["RoleNotFoundError", "NOT_FOUND", "Role role-1 not found"]);
		expect([user.name, user.code, user.message]).toStrictEqual(["RbacTargetUserNotFoundError", "NOT_FOUND", "User user-1 not found"]);
	});
});
