// ============================================
// refresh.ts - the mobile body-token refresh (ADR 029)
// ============================================
// Both transports refresh the same way from the request pipeline's point of
// view: a `RefreshCall` (from `@kit/api-client`) that resolves how the refresh
// ended. WHEN a refresh runs — the cooldown after a transient failure and the
// single flight — is the kit's (`createRefreshCooldown`,
// `createSingleFlightRefresh`); WHAT it sends is this product's:
//
// - Cookie transport (browsers): the web auth facade owns the refresh call
//   (`POST /auth/refresh` with the httpOnly cookie).
// - Token transport (mobile): `createBodyTokenRefresh` sends the stored
//   refresh token in the body and saves the rotated pair;
//   `createTokenRequestTransport` (transport.ts) wraps it with the kit's
//   cooldown and single flight, so concurrent 401s share ONE refresh — a
//   refresh token is single-use, rotating it twice would end the session.
//
// Design: SRP — this product's refresh request only; DIP — the scheduling is
// the kit's abstraction, the storage the injected `TokenProvider`.

import { parseResponseText, type RefreshCall, type RefreshResult } from "@kit/api-client";
import { apiContract, RefreshTokenBodySchema, type ApiVersion, type AuthClientType } from "@workspace/shared";

import { BodyTokenRefreshResponseSchema, type BodyTokenPair } from "./body-token-contract";
import { buildUrl, HTTP_FORBIDDEN_STATUS, HTTP_UNAUTHORIZED_STATUS, mergeProcedureHeaders } from "./http";
import type { TokenProvider } from "./token-provider";

/** The refresh route's method, from the shared contract (never re-typed). */
const REFRESH_METHOD = apiContract.auth.refresh.method;

/** What {@link createBodyTokenRefresh} needs to reach the API as the mobile client. */
export interface BodyTokenRefreshOptions {
	readonly baseUrl: string;
	readonly clientType: AuthClientType;
	readonly appVersion?: string | undefined;
	/** The client's pinned API version (ADR 094): the refresh goes where every other call goes. */
	readonly apiVersion?: ApiVersion | undefined;
	/** Static headers of the client (`ApiClientConfig.headers`), sent with the refresh too. */
	readonly headers?: Readonly<Record<string, string>> | undefined;
	readonly tokenProvider: TokenProvider;
}

/**
 * One body-token refresh (ADR 029): `POST /auth/refresh` with `{ refreshToken }`,
 * then the rotated pair is saved through the token provider.
 *
 * - `ok` — the rotated pair is saved; the waiting requests retry with it.
 * - `expired` — no valid refresh token is stored, the API refused it (401 / 403:
 *   expired, reused or revoked), or the refresh cannot be completed: the 2xx
 *   body broke its contract, or the rotated pair could not be saved. The API
 *   has already rotated (spent) the old token in the last two cases, so the
 *   session cannot continue either way.
 * - `transient` — no verdict: the stored token could not be read, the API was
 *   unreachable, or it answered anything else (5xx, 429, 426).
 *
 * **How to use:** `createSingleFlightRefresh(createRefreshCooldown(createBodyTokenRefresh({ baseUrl, clientType,
 * tokenProvider })))` — `createTokenRequestTransport` does exactly this.
 * **Where to use:** the mobile client's token transport only; browsers refresh with the cookie.
 * **Design:** Factory — returns a `RefreshCall` closure over its options; SRP — one request and its verdict;
 * DIP — reads and writes tokens only through the injected `TokenProvider`.
 */
export function createBodyTokenRefresh(options: BodyTokenRefreshOptions): RefreshCall {
	const { baseUrl, clientType, appVersion, apiVersion, headers, tokenProvider } = options;
	const url: string = buildUrl(baseUrl, apiContract.auth.refresh.path, apiVersion);

	return async (): Promise<RefreshResult> => {
		let refreshToken: string | null;
		try {
			refreshToken = await tokenProvider.getRefreshToken();
		} catch {
			return "transient";
		}
		// No token, or one no API would accept (a corrupted store): there is no session to refresh.
		const body = RefreshTokenBodySchema.safeParse({ refreshToken });
		if (!body.success) {
			return "expired";
		}

		let response: Response;
		try {
			response = await fetch(url, {
				method: REFRESH_METHOD,
				credentials: "omit",
				headers: { Accept: "application/json", "Content-Type": "application/json", ...mergeProcedureHeaders(clientType, headers, appVersion) },
				body: JSON.stringify(body.data),
			});
		} catch {
			return "transient";
		}

		if (response.status === HTTP_UNAUTHORIZED_STATUS || response.status === HTTP_FORBIDDEN_STATUS) {
			return "expired";
		}
		if (!response.ok) {
			return "transient";
		}
		return saveRotatedTokens(tokenProvider, await readRotatedTokens(response, url));
	};
}

/**
 * The rotated pair of a 2xx refresh answer, or `null` when it cannot be read:
 * the body breaks its contract (`ApiResponseContractError`) or the connection
 * dropped while it was read. Either way the API has already rotated the token.
 *
 * **Design:** SRP — reading the answer, apart from the request and the save.
 */
async function readRotatedTokens(response: Response, url: string): Promise<BodyTokenPair | null> {
	try {
		const { accessToken, refreshToken } = parseResponseText(BodyTokenRefreshResponseSchema, await response.text(), {
			method: REFRESH_METHOD,
			url,
			status: response.status,
		}).data;
		return { accessToken, refreshToken };
	} catch {
		return null;
	}
}

/**
 * Saves the rotated pair: `ok`, or `expired` when there is none or the store refused it (the old token is spent).
 *
 * **Design:** SRP — the save and its verdict; DIP — the store is the injected provider.
 */
async function saveRotatedTokens(tokenProvider: TokenProvider, tokens: BodyTokenPair | null): Promise<RefreshResult> {
	if (tokens === null) {
		return "expired";
	}
	try {
		await tokenProvider.saveTokens(tokens);
		return "ok";
	} catch {
		return "expired";
	}
}
