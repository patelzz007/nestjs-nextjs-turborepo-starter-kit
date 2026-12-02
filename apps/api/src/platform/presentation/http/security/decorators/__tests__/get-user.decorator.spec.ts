import { AccessTokenPayloadSchema, RefreshTokenPayloadSchema } from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { accessToken, createHttpContext, refreshToken, testRequest } from "../../../../../../../e2e/support/http-execution-context";
import { resolveParameter } from "../../../../../../../e2e/support/param-decorator";
import { GetUser } from "../get-user.decorator";

const UserOrNothingSchema = z.union([AccessTokenPayloadSchema, RefreshTokenPayloadSchema]).optional();

describe("GetUser", () => {
	it("answers the whole payload of an access or a refresh token", () => {
		expect(resolveParameter(GetUser(), createHttpContext(testRequest({ user: accessToken() })), UserOrNothingSchema)).toEqual(accessToken());
		expect(resolveParameter(GetUser(), createHttpContext(testRequest({ user: refreshToken() })), UserOrNothingSchema)).toEqual(refreshToken());
	});

	it("answers a field every token carries, whichever token authenticated the request", () => {
		expect(resolveParameter(GetUser("sub"), createHttpContext(testRequest({ user: accessToken({ sub: "user-7" }) })), z.string())).toBe("user-7");
		expect(resolveParameter(GetUser("email"), createHttpContext(testRequest({ user: refreshToken({ email: "r@example.com" }) })), z.string())).toBe("r@example.com");
	});

	it("answers nothing on a request no token authenticated", () => {
		expect(resolveParameter(GetUser(), createHttpContext(testRequest()), UserOrNothingSchema)).toBeUndefined();
		expect(resolveParameter(GetUser("sub"), createHttpContext(testRequest()), z.string().optional())).toBeUndefined();
	});
});
