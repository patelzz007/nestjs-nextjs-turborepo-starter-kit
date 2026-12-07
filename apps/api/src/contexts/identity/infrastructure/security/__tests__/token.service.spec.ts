import { Logger } from "@nestjs/common";
import type { FlatUserResponse } from "@workspace/shared";
import jsonwebtoken from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { TokenService } from "../token.service";

const tokens = new TokenService(createTestTypedConfig());

/** A token signed outside the service: any claims, any lifetime (none when omitted). */
function signRaw(claims: Readonly<Record<string, string | null>>, secret: string, expiresIn?: number): string {
	return jsonwebtoken.sign(claims, secret, expiresIn === undefined ? {} : { expiresIn });
}

const USER: FlatUserResponse = {
	id: "user-1",
	email: "member@example.com",
	fullName: "Member",
	isActive: true,
	isSuperAdmin: false,
	isEmailVerified: true,
	hasAdminAccess: false,
	tokenVersion: 0,
	roles: [],
	permissions: [],
};

describe("TokenService.generateSessionTokens", () => {
	it("mints a different refresh token on every rotation of the same session, even within the same second", async () => {
		const first = await tokens.generateSessionTokens(USER, "session-1", { sessionScope: "full" });
		const second = await tokens.generateSessionTokens(USER, "session-1", { sessionScope: "full" });

		expect(second.refreshToken).not.toBe(first.refreshToken);
	});

	it("keeps the session id as jti so the refresh token still identifies its session row", async () => {
		const { refreshToken } = await tokens.generateSessionTokens(USER, "session-1", { sessionScope: "full" });

		await expect(tokens.verifyRefreshToken(refreshToken)).resolves.toMatchObject({ sub: "user-1", jti: "session-1", tokenType: "refresh" });
	});

	it("stamps the session id as the access token's sid, the same on every rotation (ADR 034)", async () => {
		const first = await tokens.generateSessionTokens(USER, "session-1", { sessionScope: "full" });
		const rotated = await tokens.generateSessionTokens(USER, "session-1", { sessionScope: "full" });

		await expect(tokens.verifyAccessToken(first.accessToken)).resolves.toMatchObject({ sub: "user-1", sid: "session-1" });
		await expect(tokens.verifyAccessToken(rotated.accessToken)).resolves.toMatchObject({ sid: "session-1" });
	});
});

const CONFIG = createTestTypedConfig();
/** A lifetime already over, so a token signed with it is expired on arrival. */
const EXPIRED_SECONDS = -10;
const CHALLENGE = { sub: "user-1", challengeId: "019b76da-a810-7000-8000-0000000000c1", purpose: "LOGIN", clientType: "web", deviceInfo: null, ipAddress: null };

describe("TokenService.generateTokens", () => {
	it("defaults the access token to a full session", async () => {
		const { accessToken } = await tokens.generateTokens(USER, "session-1");

		await expect(tokens.verifyAccessToken(accessToken)).resolves.toMatchObject({ sessionScope: "full" });
	});
});

describe("TokenService verification failures", () => {
	it("tells an expired access or refresh token from an invalid one", async () => {
		const expiredAccess = signRaw({ sub: "user-1" }, CONFIG.auth.jwtAccessSecret, EXPIRED_SECONDS);
		const expiredRefresh = signRaw({ sub: "user-1" }, CONFIG.auth.jwtRefreshSecret, EXPIRED_SECONDS);

		await expect(tokens.verifyAccessToken(expiredAccess)).rejects.toMatchObject({ response: { error: "ACCESS_TOKEN_EXPIRED" } });
		await expect(tokens.verifyAccessToken("not-a-jwt")).rejects.toMatchObject({ response: { error: "ACCESS_TOKEN_INVALID" } });
		await expect(tokens.verifyRefreshToken(expiredRefresh)).rejects.toMatchObject({ response: { error: "REFRESH_TOKEN_EXPIRED" } });
		await expect(tokens.verifyRefreshToken("not-a-jwt")).rejects.toMatchObject({ response: { error: "REFRESH_TOKEN_INVALID" } });
	});

	it("refuses a correctly signed token whose payload is not the expected shape, and logs it as a schema failure", async () => {
		const error = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
		const strangeAccess = signRaw({ sub: "user-1" }, CONFIG.auth.jwtAccessSecret);
		const strangeRefresh = signRaw({ sub: "user-1" }, CONFIG.auth.jwtRefreshSecret);

		await expect(tokens.verifyAccessToken(strangeAccess)).rejects.toMatchObject({ response: { error: "ACCESS_TOKEN_INVALID" } });
		await expect(tokens.verifyRefreshToken(strangeRefresh)).rejects.toMatchObject({ response: { error: "REFRESH_TOKEN_INVALID" } });
		expect(error.mock.calls.map(([message]) => String(message).split(":").at(0))).toStrictEqual([
			"Access token payload failed schema validation",
			"Refresh token payload failed schema validation",
		]);
		error.mockRestore();
	});
});

describe("TokenService email verification tokens", () => {
	it("round-trips the address, and refuses anything else", async () => {
		const token: string = await tokens.generateEmailVerificationToken("member@example.com");

		await expect(tokens.verifyEmailToken(token)).resolves.toBe("member@example.com");
		await expect(tokens.verifyEmailToken("not-a-jwt")).rejects.toThrow("Invalid or expired verification token");
	});
});

describe("TokenService impersonation tokens", () => {
	it("mints an access token that names the impersonator and the impersonation session", async () => {
		const token: string = await tokens.generateImpersonationToken(USER, "admin-1", "imp-1");

		await expect(tokens.verifyAccessToken(token)).resolves.toMatchObject({ sub: "user-1", isImpersonating: true, originalUserId: "admin-1", impersonationSessionId: "imp-1" });
	});
});

describe("TokenService two-factor challenge references", () => {
	it("round-trips a challenge reference", async () => {
		const ref: string = await tokens.signChallengeRef({
			sub: "user-1",
			challengeId: CHALLENGE.challengeId,
			purpose: "LOGIN",
			clientType: "web",
			deviceInfo: null,
			ipAddress: null,
		});

		await expect(tokens.verifyChallengeRef(ref)).resolves.toEqual({
			userId: "user-1",
			challengeId: CHALLENGE.challengeId,
			purpose: "LOGIN",
			firstFactor: "PASSWORD",
			clientType: "web",
			deviceInfo: null,
			ipAddress: null,
		});
	});

	it("carries the first factor of a magic-link sign-in", async () => {
		const ref: string = await tokens.signChallengeRef({
			sub: "user-1",
			challengeId: CHALLENGE.challengeId,
			purpose: "LOGIN",
			firstFactor: "MAGIC_LINK",
			clientType: "web",
			deviceInfo: null,
			ipAddress: null,
		});

		await expect(tokens.verifyChallengeRef(ref)).resolves.toMatchObject({ purpose: "LOGIN", firstFactor: "MAGIC_LINK" });
	});

	it("refuses an expired, malformed or wrongly shaped reference", async () => {
		const expired = signRaw(CHALLENGE, CONFIG.auth.twoFactorPendingSecret, EXPIRED_SECONDS);
		const strange = signRaw({ sub: "user-1" }, CONFIG.auth.twoFactorPendingSecret);

		await expect(tokens.verifyChallengeRef(expired)).rejects.toThrow("MFA challenge expired — sign in again");
		await expect(tokens.verifyChallengeRef("not-a-jwt")).rejects.toThrow("Invalid or expired MFA challenge");
		await expect(tokens.verifyChallengeRef(strange)).rejects.toThrow("Invalid or expired MFA challenge");
	});
});

describe("TokenService.generateAccessToken", () => {
	it("mints an access token bound to an existing device session (sid), without a refresh token", async () => {
		const accessToken: string = await tokens.generateAccessToken(USER, "session-7");

		expect(await tokens.verifyAccessToken(accessToken)).toMatchObject({ sub: "user-1", sid: "session-7" });
	});
});
