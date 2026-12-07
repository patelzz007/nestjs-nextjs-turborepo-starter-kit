import { describe, expect, it } from "vitest";

import {
	API_KEY_SECRET_BYTES,
	authenticateApiKey,
	extractApiKey,
	firstHeaderValue,
	hashApiKey,
	isJwtShapedToken,
	issueApiKey,
	randomApiKeySecret,
	type ApiKeyContext,
	type ApiKeyVerifier,
} from "../index";

type Scope = "POS" | "INTEGRATION";

interface KeyContext extends ApiKeyContext<Scope> {
	readonly apiKeyId: string;
}

const POS_KEY = "mk_live_pos-secret";
const INTEGRATION_KEY = "mk_live_integration-secret";
const JWT = "header.payload.signature";

/** A verifier that knows exactly the keys it is given. */
function verifierOf(keys: Readonly<Record<string, KeyContext>>): ApiKeyVerifier<KeyContext> {
	return { verify: (plaintext: string): Promise<KeyContext | null> => Promise.resolve(keys[plaintext] ?? null) };
}

const VERIFIER = verifierOf({ [POS_KEY]: { scope: "POS", apiKeyId: "k-pos" }, [INTEGRATION_KEY]: { scope: "INTEGRATION", apiKeyId: "k-int" } });

describe("issueApiKey", () => {
	it("prefixes the secret, stores its SHA-256 and keeps a display prefix", () => {
		const key = issueApiKey({ plaintextPrefix: "mk_live_", displayPrefixLength: 16, secret: (): string => "abcdefghijklmnop" });

		expect(key).toStrictEqual({
			plaintext: "mk_live_abcdefghijklmnop",
			hash: hashApiKey("mk_live_abcdefghijklmnop"),
			prefix: "mk_live_abcdefgh",
		});
	});

	it("draws a fresh random secret by default", () => {
		const first = issueApiKey({ plaintextPrefix: "mk_live_", displayPrefixLength: 16 });
		const second = issueApiKey({ plaintextPrefix: "mk_live_", displayPrefixLength: 16 });

		expect(first.plaintext).not.toBe(second.plaintext);
		expect(Buffer.from(randomApiKeySecret(), "base64")).toHaveLength(API_KEY_SECRET_BYTES);
	});

	it("hashes as lowercase hex SHA-256 of the UTF-8 plaintext", () => {
		expect(hashApiKey("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
	});
});

describe("extractApiKey", () => {
	it("reads a Bearer key first, then X-API-Key", () => {
		expect(extractApiKey({ authorization: `Bearer ${POS_KEY}`, apiKeyHeader: INTEGRATION_KEY })).toBe(POS_KEY);
		expect(extractApiKey({ authorization: "Basic abc", apiKeyHeader: INTEGRATION_KEY })).toBe(INTEGRATION_KEY);
		expect(extractApiKey({ authorization: "Bearer ", apiKeyHeader: [INTEGRATION_KEY, "other"] })).toBe(INTEGRATION_KEY);
	});

	it("finds nothing in absent or empty headers", () => {
		expect(extractApiKey({})).toBeUndefined();
		expect(extractApiKey({ apiKeyHeader: "" })).toBeUndefined();
		expect(firstHeaderValue(["", "repeat"])).toBeUndefined();
	});

	it("tells a JWT from a key", () => {
		expect(isJwtShapedToken(JWT)).toBe(true);
		expect(isJwtShapedToken(POS_KEY)).toBe(false);
	});
});

describe("authenticateApiKey", () => {
	it("leaves a request without a key, or with a JWT, to the other authentication", async () => {
		await expect(authenticateApiKey({}, [VERIFIER], ["INTEGRATION"])).resolves.toStrictEqual({ kind: "none" });
		await expect(authenticateApiKey({ authorization: `Bearer ${JWT}` }, [VERIFIER], ["INTEGRATION"])).resolves.toStrictEqual({ kind: "none" });
	});

	it("authenticates a known key the route's scopes accept", async () => {
		await expect(authenticateApiKey({ apiKeyHeader: INTEGRATION_KEY }, [VERIFIER], ["INTEGRATION"])).resolves.toStrictEqual({
			kind: "authenticated",
			context: { scope: "INTEGRATION", apiKeyId: "k-int" },
		});
	});

	it("refuses a key whose scope the route does not accept, and an unknown key", async () => {
		await expect(authenticateApiKey({ apiKeyHeader: POS_KEY }, [VERIFIER], ["INTEGRATION"])).resolves.toStrictEqual({
			kind: "scope_forbidden",
			context: { scope: "POS", apiKeyId: "k-pos" },
		});
		await expect(authenticateApiKey({ apiKeyHeader: "mk_live_unknown" }, [VERIFIER], ["INTEGRATION"])).resolves.toStrictEqual({ kind: "invalid" });
		await expect(authenticateApiKey({ apiKeyHeader: POS_KEY }, [], ["POS"])).resolves.toStrictEqual({ kind: "invalid" });
	});

	it("tries verifiers in order until one knows the key", async () => {
		const empty = verifierOf({});

		await expect(authenticateApiKey({ apiKeyHeader: POS_KEY }, [empty, VERIFIER], ["POS"])).resolves.toMatchObject({ kind: "authenticated" });
	});
});
