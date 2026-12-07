import { describe, expect, it } from "vitest";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { CryptoService } from "../crypto.service";

const crypto = new CryptoService(createTestTypedConfig({ BCRYPT_SALT_ROUNDS: "10" }));

/** Two refresh JWTs of one user share their first 72 bytes (header + the start of `sub`) — exactly what bcrypt reads. */
const SHARED_PREFIX = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${"a".repeat(72)}`;
const OLD_TOKEN = `${SHARED_PREFIX}.old-signature`;
const NEW_TOKEN = `${SHARED_PREFIX}.new-signature`;

describe("CryptoService refresh-token digests", () => {
	it("tells apart two refresh tokens that share their first 72 bytes (bcrypt would not)", async () => {
		const digest: string = crypto.hashRefreshToken(NEW_TOKEN);

		expect(crypto.matchesRefreshToken(NEW_TOKEN, digest)).toBe(true);
		expect(crypto.matchesRefreshToken(OLD_TOKEN, digest)).toBe(false);
		// The reason refresh tokens are not bcrypt-hashed: bcrypt truncates at 72 bytes.
		expect(await crypto.compare(OLD_TOKEN, await crypto.hash(NEW_TOKEN))).toBe(true);
	});

	it("stores a lowercase hex SHA-256 digest and recognizes only that format", () => {
		const digest: string = crypto.hashRefreshToken(NEW_TOKEN);

		expect(digest).toMatch(/^[0-9a-f]{64}$/);
		expect(crypto.isRefreshTokenDigest(digest)).toBe(true);
		expect(crypto.isRefreshTokenDigest("$2b$10$abcdefghijklmnopqrstuuMmdy4.7HhNVxpgXkTc8FtWv9bc2E7bu")).toBe(false);
		expect(crypto.isRefreshTokenDigest("")).toBe(false);
	});

	it("rejects a digest of a different length without throwing", () => {
		expect(crypto.matchesRefreshToken(NEW_TOKEN, "abc")).toBe(false);
	});
});

describe("CryptoService one-time secrets", () => {
	it("generates a 64-hex-character random token, different each time", () => {
		const token: string = crypto.generateRandomToken();

		expect(token).toMatch(/^[0-9a-f]{64}$/);
		expect(crypto.generateRandomToken()).not.toBe(token);
	});

	it("digests a one-time token to the same SHA-256 hex every time", () => {
		expect(crypto.hashTokenDigest("token")).toBe("3c469e9d6c5875d37a43f353d4f88e61fcf812c66eee3457465a40b0da4153e0");
		expect(crypto.hashTokenDigest("token")).toBe(crypto.hashTokenDigest("token"));
	});

	it("generates a numeric code of the requested length", () => {
		expect(crypto.generateNumericCode(6)).toMatch(/^\d{6}$/);
		expect(crypto.generateNumericCode(0)).toBe("");
	});
});
