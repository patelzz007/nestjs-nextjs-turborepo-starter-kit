// The proxy's silent refresh, end to end: when it fires, what it does with each answer of `POST /auth/refresh`,
// the server-to-server call itself (against a stubbed fetch) and the log line it writes. The runtime is set to
// development here, so the log line is written (it is silent under `NODE_ENV=test`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	isAccessTokenExpired,
	isDocumentNavigation,
	logProxyRefresh,
	refreshSessionFromProxy,
	REFRESH_TIMEOUT_MS,
	resolveProxySessionRefresh,
	shouldAttemptProxyRefresh,
	type ProxyRefreshResult,
	type ProxySessionRefreshInput,
} from "../proxy-refresh";

vi.mock("../../../../api/config", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../../../api/config")>()),
	RUNTIME_NODE_ENV: "development",
}));

const ACCESS = "accessToken";
const REFRESH = "refreshToken";
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1_000;

/** An unsigned JWT whose payload is `claims` (the proxy only decodes, never verifies). */
function jwt(claims: object): string {
	const payload = btoa(JSON.stringify(claims)).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
	return `header.${payload}.signature`;
}

function expiringIn(seconds: number): string {
	return jwt({ sub: "user-1", exp: Math.floor(Date.now() / MS_PER_SECOND) + seconds });
}

function input(attempt: ProxyRefreshResult, overrides: Partial<ProxySessionRefreshInput> = {}): ProxySessionRefreshInput {
	return {
		accessToken: expiringIn(-SECONDS_PER_MINUTE),
		refreshToken: "refresh-1",
		isDocumentNavigation: true,
		isAuthRoute: false,
		isPublicRoute: false,
		tokenAuthRoute: false,
		accessTokenCookieName: ACCESS,
		refreshTokenCookieName: REFRESH,
		app: "web",
		pathname: "/rewards",
		attemptRefresh: (): Promise<ProxyRefreshResult> => Promise.resolve(attempt),
		...overrides,
	};
}

let warnings: string[];

beforeEach((): void => {
	warnings = [];
	vi.spyOn(console, "warn").mockImplementation((line: string): void => {
		warnings.push(line);
	});
});

afterEach((): void => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("isAccessTokenExpired", () => {
	it("is true for a token past (or within the skew of) its expiry, false for a fresh one", () => {
		expect(isAccessTokenExpired(expiringIn(-1))).toBe(true);
		expect(isAccessTokenExpired(expiringIn(10))).toBe(true);
		expect(isAccessTokenExpired(expiringIn(SECONDS_PER_MINUTE * 10))).toBe(false);
	});

	it("leaves a token it cannot read the expiry of alone", () => {
		expect(isAccessTokenExpired(jwt({ sub: "user-1" }))).toBe(false);
		expect(isAccessTokenExpired("not-a-jwt")).toBe(false);
	});
});

describe("shouldAttemptProxyRefresh on protected routes", () => {
	const base = { isAuthRoute: false, isPublicRoute: false, tokenAuthRoute: false, isDocumentNavigation: true };

	it("refreshes a page navigation whose access token expired", () => {
		expect(shouldAttemptProxyRefresh({ ...base, accessToken: expiringIn(-1), refreshToken: "r" })).toBe(true);
	});

	it("does not refresh a request without any session cookie", () => {
		expect(shouldAttemptProxyRefresh({ ...base, accessToken: undefined, refreshToken: undefined })).toBe(false);
	});

	it("does not refresh a prefetch, a public page, a fresh token, or a request missing either token", () => {
		expect(shouldAttemptProxyRefresh({ ...base, isDocumentNavigation: false, accessToken: expiringIn(-1), refreshToken: "r" })).toBe(false);
		expect(shouldAttemptProxyRefresh({ ...base, isPublicRoute: true, accessToken: expiringIn(-1), refreshToken: "r" })).toBe(false);
		expect(shouldAttemptProxyRefresh({ ...base, accessToken: expiringIn(SECONDS_PER_MINUTE * 10), refreshToken: "r" })).toBe(false);
		expect(shouldAttemptProxyRefresh({ ...base, accessToken: undefined, refreshToken: "r" })).toBe(false);
		expect(shouldAttemptProxyRefresh({ ...base, accessToken: expiringIn(-1), refreshToken: undefined })).toBe(false);
	});
});

describe("resolveProxySessionRefresh", () => {
	it("does nothing when no refresh is due", async () => {
		const attemptRefresh = vi.fn<ProxySessionRefreshInput["attemptRefresh"]>();
		const fresh = expiringIn(SECONDS_PER_MINUTE * 10);

		await expect(resolveProxySessionRefresh({ ...input({ ok: true, status: 200, setCookies: [] }), accessToken: fresh, attemptRefresh })).resolves.toStrictEqual({
			rotatedCookies: [],
			effectiveAccessToken: fresh,
			sessionDead: false,
		});
		expect(attemptRefresh).not.toHaveBeenCalled();
	});

	it("forwards both rotated cookies and serves the page with the new access token", async () => {
		const setCookies = [`${ACCESS}=new-access; HttpOnly`, `${REFRESH}=new-refresh; HttpOnly`];

		const outcome = await resolveProxySessionRefresh(input({ ok: true, status: 200, setCookies }));

		expect(outcome).toStrictEqual({ rotatedCookies: setCookies, effectiveAccessToken: "new-access", sessionDead: false });
		expect(warnings.join()).toContain("[proxy:web] /rewards: refreshed — rotated 2 cookie(s) (API 200");
	});

	it("keeps the stale session when a 200 did not carry both rotated cookies", async () => {
		const outcome = await resolveProxySessionRefresh(input({ ok: true, status: 200, setCookies: [`${REFRESH}=only-refresh`] }));

		expect(outcome.rotatedCookies).toStrictEqual([]);
		expect(warnings.join()).toContain("refresh response missing rotated auth cookies");
	});

	it.each([401, 403])("marks the session dead when the API rejects the refresh token (%i)", async (status: number) => {
		await expect(resolveProxySessionRefresh(input({ ok: false, status, setCookies: [] }))).resolves.toMatchObject({ sessionDead: true });
		expect(warnings.join()).toContain("dead-session — refresh rejected, clearing cookies");
	});

	it("keeps the session through a cooldown and a transient failure, saying which", async () => {
		await resolveProxySessionRefresh(input({ ok: false, status: 0, setCookies: [], skipped: true }));
		await resolveProxySessionRefresh(input({ ok: false, status: 0, setCookies: [], errorDetail: "connect ECONNREFUSED" }));
		await resolveProxySessionRefresh(input({ ok: false, status: 503, setCookies: [] }));

		expect(warnings).toHaveLength(3);
		expect(warnings.at(0)).toContain("cooldown-active");
		expect(warnings.at(1)).toContain("refresh failed (network/5xx) — connect ECONNREFUSED, keeping stale session");
		expect(warnings.at(2)).toContain("refresh failed (network/5xx), keeping stale session (API 503");
	});

	it("lets an auth route bypass the cooldown", async () => {
		const attemptRefresh = vi.fn<ProxySessionRefreshInput["attemptRefresh"]>().mockResolvedValue({ ok: false, status: 0, setCookies: [] });

		await resolveProxySessionRefresh({ ...input({ ok: false, status: 0, setCookies: [] }), isAuthRoute: true, attemptRefresh });

		expect(attemptRefresh).toHaveBeenCalledWith("refresh-1", { bypassCooldown: true });
	});
});

describe("isDocumentNavigation", () => {
	function headers(values: Readonly<Record<string, string>>): { get: (name: string) => string | null } {
		return { get: (name: string): string | null => values[name] ?? null };
	}

	it("is true for a navigation, or a request that accepts HTML", () => {
		expect(isDocumentNavigation(headers({ "sec-fetch-mode": "navigate" }))).toBe(true);
		expect(isDocumentNavigation(headers({ accept: "text/html,application/xhtml+xml" }))).toBe(true);
	});

	it("is false for a data request or a request without an Accept header", () => {
		expect(isDocumentNavigation(headers({ "sec-fetch-mode": "cors", accept: "text/x-component" }))).toBe(false);
		expect(isDocumentNavigation(headers({}))).toBe(false);
	});
});

describe("logProxyRefresh", () => {
	it("names the app, the page, the outcome, the API status and the time it took", () => {
		logProxyRefresh({ app: "admin", pathname: "/users", status: 200, elapsedMs: 42, outcome: "refreshed", rotatedCookieCount: 2 });

		expect(warnings).toStrictEqual(["[proxy:admin] /users: refreshed — rotated 2 cookie(s) (API 200, 42ms)"]);
	});
});

describe("refreshSessionFromProxy", () => {
	const CONFIG = {
		apiBaseUrl: "http://api.test",
		refreshTokenName: REFRESH,
		accessTokenName: ACCESS,
		refreshToken: "refresh-1",
		clientType: "web",
		clientOrigin: "http://web.test",
	} satisfies Parameters<typeof refreshSessionFromProxy>[0];

	it("posts the refresh cookie with the mutation intent and client type, and returns the rotated cookies", async () => {
		const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200, headers: [["set-cookie", `${ACCESS}=a`]] }));
		vi.stubGlobal("fetch", fetchMock);

		await expect(refreshSessionFromProxy(CONFIG)).resolves.toStrictEqual({ ok: true, status: 200, setCookies: [`${ACCESS}=a`] });

		const [url, init] = fetchMock.mock.lastCall ?? [];
		if (url === undefined) {
			throw new Error("No refresh call");
		}
		expect(new Request(url).url).toMatch(/^http:\/\/api\.test\/.*auth\/refresh$/u);
		expect(init?.method).toBe("POST");
		expect(new Headers(init?.headers).get("cookie")).toBe(`${REFRESH}=refresh-1`);
		expect(new Headers(init?.headers).get("origin")).toBe("http://web.test");
	});

	it("never throws: a failed call reports status 0 with the underlying cause", async () => {
		vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED 127.0.0.1:8080") })));
		await expect(refreshSessionFromProxy(CONFIG)).resolves.toStrictEqual({ ok: false, status: 0, setCookies: [], errorDetail: "connect ECONNREFUSED 127.0.0.1:8080" });

		vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new Error("socket hang up")));
		await expect(refreshSessionFromProxy(CONFIG)).resolves.toMatchObject({ status: 0, errorDetail: "socket hang up" });
	});

	it("gives up after its timeout so navigation never blocks", async () => {
		vi.useFakeTimers();
		try {
			vi.stubGlobal(
				"fetch",
				vi.fn<typeof fetch>().mockImplementation(
					(_url, init): Promise<Response> =>
						new Promise<Response>((_resolve, reject): void => {
							init?.signal?.addEventListener("abort", (): void => {
								reject(new Error("Aborted"));
							});
						}),
				),
			);
			const refreshing = refreshSessionFromProxy(CONFIG);
			await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS);

			await expect(refreshing).resolves.toMatchObject({ ok: false, status: 0, errorDetail: "Aborted" });
		} finally {
			vi.useRealTimers();
		}
	});
});
