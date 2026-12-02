import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";

import { accessToken, createHttpContext, testRequest } from "../../../../../../../e2e/support/http-execution-context";
import { ADMIN_ACCESS_MESSAGE_KEY } from "../../admin-access";
import { AdminAccessGuard } from "../admin-access.guard";

const guard = new AdminAccessGuard(new Reflector());

describe("AdminAccessGuard", () => {
	it("lets a caller whose access token carries admin access through", () => {
		expect(guard.canActivate(createHttpContext(testRequest({ user: accessToken({ hasAdminAccess: true }) })))).toBe(true);
	});

	it("refuses anyone else with the generic message, or the route's own @AdminAccessOnly message", () => {
		const plainUser = testRequest({ user: accessToken({ hasAdminAccess: false }) });

		expect(() => guard.canActivate(createHttpContext(plainUser))).toThrow("Admin access required.");
		expect(() => guard.canActivate(createHttpContext(plainUser, { [ADMIN_ACCESS_MESSAGE_KEY]: "Only admins manage tenants." }))).toThrow("Only admins manage tenants.");
		expect(() => guard.canActivate(createHttpContext(testRequest()))).toThrow(ForbiddenException);
	});
});
