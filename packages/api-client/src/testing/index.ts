// ============================================
// @workspace/api-client/testing — test-only fetch helpers ("./testing")
// ============================================
// Shared by this package's suites and by the suites of the packages built on
// it (`@workspace/client`). NEVER import this in production code — it exists
// solely so tests can stub `fetch`, assert on its calls, and keep tokens in
// memory instead of a device's secret store.
import type { DataValue } from "@workspace/shared";
import { isStringPrimitive, LIST_SLOT_INDEX } from "@workspace/shared";
import type { Mock } from "vitest";
import { z } from "zod";

import type { BodyTokenPair } from "../body-token-contract";
import type { TokenProvider } from "../token-provider";

/** Signature of the stubbed global `fetch` used across the test suite. */
export type FetchImpl = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface FetchCall {
	readonly input: RequestInfo | URL;
	readonly init: RequestInit;
}

/**
 * A JSON `Response` with `status` and `body`, as the API would send it.
 *
 * **How to use:** `fetchMock.mockResolvedValue(jsonResponse(200, { success: true, data, meta }))`.
 * **Where to use:** tests only.
 * **Design:** a test-data factory (one place sets the content type).
 */
export function jsonResponse(status: number, body: DataValue): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

/**
 * The URL a `fetch` call was made with, whatever form its first argument took.
 *
 * **How to use:** `expect(inputUrl(firstFetchCall(fetchMock).input)).toBe(url)`.
 * **Where to use:** tests only.
 * **Design:** normalises the three `RequestInfo | URL` shapes (no `typeof` — shared guard).
 */
export function inputUrl(input: RequestInfo | URL): string {
	if (isStringPrimitive(input)) return input;
	if (input instanceof Request) return input.url;
	return input.href;
}

/** `HeadersInit` as a list of `[name, value]` pairs. */
const HeaderPairsSchema = z.array(z.tuple([z.string(), z.string()]));
/** `HeadersInit` as a plain `name → value` record. */
const HeaderRecordSchema = z.record(z.string(), z.string());

/**
 * A call's headers as a plain record, whatever `HeadersInit` shape was passed.
 *
 * **How to use:** `expect(headersOf(call.init)["X-Client-Type"]).toBe("web")`.
 * **Where to use:** tests only.
 * **Design:** Zod-checked normalisation of the three `HeadersInit` shapes.
 */
export function headersOf(init: RequestInit): Record<string, string> {
	const headers = init.headers;
	if (headers === undefined) return {};
	if (headers instanceof Headers) {
		const result: Record<string, string> = {};
		headers.forEach((value, key) => {
			result[key] = value;
		});
		return result;
	}
	const pairs = HeaderPairsSchema.safeParse(headers);
	if (pairs.success) return Object.fromEntries(pairs.data);
	return HeaderRecordSchema.parse(headers);
}

/**
 * The first call a `fetch` mock received; throws when it was never called.
 *
 * **How to use:** `const { input, init } = firstFetchCall(fetchMock)`.
 * **Where to use:** tests only.
 * **Design:** a named accessor (no numeric index at call sites).
 */
export function firstFetchCall(mock: Mock<FetchImpl>): FetchCall {
	const call = mock.mock.calls[LIST_SLOT_INDEX.first];
	if (call === undefined) throw new Error("fetch was never called");
	const [input, init] = call;
	return { input, init: init ?? {} };
}

/**
 * Every call a `fetch` mock received, in order.
 *
 * **How to use:** `expect(fetchCalls(fetchMock).map((call) => inputUrl(call.input))).toEqual([...])`.
 * **Where to use:** tests only.
 * **Design:** maps the mock's tuples to named fields.
 */
export function fetchCalls(mock: Mock<FetchImpl>): FetchCall[] {
	return mock.mock.calls.map((call) => {
		const [input, init] = call;
		return { input, init: init ?? {} };
	});
}

/**
 * The `data` of a successful `POST /auth/refresh` for client type `mobile`
 * (`RefreshMobileResponseSchema`): the message, the body-transport marker and
 * the rotated pair — what the API answers.
 *
 * **How to use:** `jsonResponse(200, { success: true, data: rotatedTokensBody(pair), meta })`.
 * **Where to use:** token-transport refresh tests.
 * **Design:** a test-data factory matching the API's contract.
 */
export function rotatedTokensBody(pair: BodyTokenPair): DataValue {
	return { message: "Tokens refreshed successfully", tokenTransport: "body", accessToken: pair.accessToken, refreshToken: pair.refreshToken };
}

/**
 * A {@link TokenProvider} kept in memory, recording what the client did with
 * it. Stands in for the device's secret store in tests.
 *
 * **How to use:** `const tokens = new MemoryTokenProvider({ accessToken, refreshToken })`, then assert on
 * `savedPairs` / `clearCount`.
 * **Where to use:** tests only.
 * **Design:** a Fake implementing the `TokenProvider` port (LSP: swaps in for the secure store).
 */
export class MemoryTokenProvider implements TokenProvider {
	/** Every pair the client saved, oldest first. */
	public readonly savedPairs: BodyTokenPair[] = [];
	private _tokens: BodyTokenPair | null;
	private _clearCount = 0;

	/**
	 * @param tokens the pair already stored (`null`: signed out).
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** starting state injected.
	 */
	public constructor(tokens: BodyTokenPair | null = null) {
		this._tokens = tokens;
	}

	/**
	 * How many times the client cleared the tokens.
	 *
	 * **How to use:** `expect(tokens.clearCount).toBe(1)`.
	 * **Where to use:** tests of session end.
	 * **Design:** read-only accessor.
	 */
	public get clearCount(): number {
		return this._clearCount;
	}

	/**
	 * The stored access token, or `null`.
	 *
	 * **How to use:** called by the client.
	 * **Where to use:** the `TokenProvider` port.
	 * **Design:** port method.
	 */
	public getAccessToken(): Promise<string | null> {
		return Promise.resolve(this._tokens?.accessToken ?? null);
	}

	/**
	 * The stored refresh token, or `null`.
	 *
	 * **How to use:** called by the client.
	 * **Where to use:** the `TokenProvider` port.
	 * **Design:** port method.
	 */
	public getRefreshToken(): Promise<string | null> {
		return Promise.resolve(this._tokens?.refreshToken ?? null);
	}

	/**
	 * Stores a rotated pair and records it.
	 *
	 * **How to use:** called by the client after a refresh or sign-in.
	 * **Where to use:** the `TokenProvider` port.
	 * **Design:** port method that also records (a spy built in).
	 */
	public saveTokens(tokens: BodyTokenPair): Promise<void> {
		this._tokens = tokens;
		this.savedPairs.push(tokens);
		return Promise.resolve();
	}

	/**
	 * Forgets the pair and counts the clear.
	 *
	 * **How to use:** called by the client when the session ends.
	 * **Where to use:** the `TokenProvider` port.
	 * **Design:** port method that also counts.
	 */
	public clearTokens(): Promise<void> {
		this._tokens = null;
		this._clearCount += 1;
		return Promise.resolve();
	}
}
