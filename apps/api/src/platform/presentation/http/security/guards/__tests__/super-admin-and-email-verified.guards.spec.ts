import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { accessToken, createHttpContext, refreshToken, testRequest } from "../../../../../../../e2e/support/http-execution-context";
import { EmailVerifiedGuard } from "../email-verified.guard";
import { SuperAdminGuard } from "../super-admin.guard";

/** The `error` code of the 403 `run` throws. */
function refusalCode(run: () => boolean): string | undefined {
	try {
		run();
	} catch (error) {
		if (error instanceof ForbiddenException) {
			return z.object({ error: z.string() }).parse(error.getResponse()).error;
		}
		throw error;
	}
	return undefined;
}

describe("SuperAdminGuard", () => {
	const guard = new SuperAdminGuard();

	it("lets a signed-in SuperAdmin through", () => {
		expect(guard.canActivate(createHttpContext(testRequest({ user: accessToken({ isSuperAdmin: true }) })))).toBe(true);
	});

	it("refuses anyone else with 403 SUPER_ADMIN_REQUIRED: a member, a refresh token, or no token", () => {
		for (const user of [accessToken({ isSuperAdmin: false }), refreshToken(), undefined]) {
			expect(refusalCode(() => guard.canActivate(createHttpContext(testRequest({ user }))))).toBe("SUPER_ADMIN_REQUIRED");
		}
	});
});

describe("EmailVerifiedGuard", () => {
	const guard = new EmailVerifiedGuard();

	it("lets a user with a verified email through", () => {
		expect(guard.canActivate(createHttpContext(testRequest({ user: accessToken({ isEmailVerified: true }) })))).toBe(true);
	});

	it("refuses an unverified email, and a token that does not say, with 403 EMAIL_NOT_VERIFIED", () => {
		expect(refusalCode(() => guard.canActivate(createHttpContext(testRequest({ user: accessToken({ isEmailVerified: false }) }))))).toBe("EMAIL_NOT_VERIFIED");
		expect(refusalCode(() => guard.canActivate(createHttpContext(testRequest({ user: refreshToken() }))))).toBe("EMAIL_NOT_VERIFIED");
	});

	it("refuses a request no token authenticated with 403 UNAUTHENTICATED", () => {
		expect(refusalCode(() => guard.canActivate(createHttpContext(testRequest())))).toBe("UNAUTHENTICATED");
	});
});
