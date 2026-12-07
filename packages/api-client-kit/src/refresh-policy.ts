// ============================================
// refresh-policy.ts - how a client refreshes its session: the verdict, the cooldown, the single flight
// ============================================
// Every transport refreshes the same way from the request pipeline's point of view: a `RefreshCall` that resolves
// how the refresh ended. What the refresh actually sends (a cookie, a refresh token in the body, an OAuth refresh
// grant) is the product's; this file only decides WHEN a refresh runs:
//
// - `createRefreshCooldown` — after a transient failure (the API was unreachable), further refreshes are skipped for
//   a while instead of hammering a dead API on every 401.
// - `createSingleFlightRefresh` — concurrent 401s share ONE refresh. A rotating refresh token is single-use:
//   rotating it twice would end the session.
//
// Design: SRP — scheduling only, no transport; OCP — any `RefreshCall` is wrapped without editing this file;
// Decorator — both functions take a `RefreshCall` and return one with the same contract.

import { z } from "zod";

import { createTransientFailureBreaker } from "./transient-failure-breaker";

/**
 * The three ways a refresh ends.
 *
 * - `ok` — the session was renewed: retry the request.
 * - `expired` — the session is dead (refused, revoked, no token): end it.
 * - `transient` — no verdict (network, 5xx, 429): fail only this request; an unreachable API is not a dead session.
 */
export const RefreshResultSchema = z.enum(["ok", "expired", "transient"]);

/** How a refresh ended — see {@link RefreshResultSchema}. */
export type RefreshResult = z.output<typeof RefreshResultSchema>;

/** One refresh attempt: the transport's work, resolved to its verdict. Never rejects for an expected failure. */
export type RefreshCall = () => Promise<RefreshResult>;

/** After a transient refresh failure, further refreshes are skipped for this long (mirrors a server proxy's fall-through). */
export const REFRESH_TRANSIENT_COOLDOWN_MS = 30_000;

/** The one key of a client's refresh breaker: a client holds one session. */
const CLIENT_SESSION_KEY = "session";

/** Every tracked key of a single-session breaker. */
const SINGLE_SESSION_KEYS = 1;

/** A single-session breaker opens its circuit on the first transient failure. */
const SINGLE_SESSION_CIRCUIT_THRESHOLD = 1;

/**
 * Wraps a refresh so a dead API is not re-hit on every 401: inside the cooldown that follows a transient failure, the
 * call resolves `"transient"` without touching the API. An expired session or a success settles it, so the next 401
 * is a fresh attempt. Keeps how the refresh ended, so callers can tell a dead session from an unreachable API.
 *
 * **How to use:** `const refresh = createRefreshCooldown(performRefresh);` then call `refresh()` from the 401 handler.
 * Pass a second argument to change the cooldown (tests use a short one).
 * **Where to use:** around the one refresh call a client owns — the browser's cookie refresh, the mobile body-token
 * refresh. A server proxy that refreshes for many sessions uses {@link createTransientFailureBreaker} with one key per
 * session instead.
 * **Design:** Decorator — same `RefreshCall` contract in and out; DIP — depends on the `RefreshCall` abstraction and
 * the breaker, never on a transport; SRP — the cooldown decision only.
 */
export function createRefreshCooldown(refresh: RefreshCall, cooldownMs: number = REFRESH_TRANSIENT_COOLDOWN_MS): RefreshCall {
	const breaker = createTransientFailureBreaker({
		cooldownMs,
		circuitThreshold: SINGLE_SESSION_CIRCUIT_THRESHOLD,
		circuitWindowMs: cooldownMs,
		maxTrackedKeys: SINGLE_SESSION_KEYS,
	});

	return async (): Promise<RefreshResult> => {
		if (breaker.isCoolingDown(CLIENT_SESSION_KEY)) {
			return "transient";
		}

		const result = await refresh();
		if (result === "transient") {
			breaker.recordTransientFailure(CLIENT_SESSION_KEY);
		} else {
			breaker.recordSettled(CLIENT_SESSION_KEY);
		}
		return result;
	};
}

/**
 * Single flight: while one refresh runs, every caller joins it instead of starting its own. Once it settles
 * (resolved or rejected), the next call starts a fresh refresh.
 *
 * **How to use:** `const refresh = createSingleFlightRefresh(createRefreshCooldown(performRefresh));`.
 * **Where to use:** around any refresh whose token is single-use (rotating refresh tokens), so that the burst of 401s
 * a page load produces spends the token once.
 * **Design:** Decorator — same `RefreshCall` contract in and out; SRP — de-duplication only, composed with the
 * cooldown rather than merged into it.
 */
export function createSingleFlightRefresh(refresh: RefreshCall): RefreshCall {
	let inFlight: Promise<RefreshResult> | null = null;

	return (): Promise<RefreshResult> => {
		inFlight ??= (async (): Promise<RefreshResult> => {
			try {
				return await refresh();
			} finally {
				inFlight = null;
			}
		})();
		return inFlight;
	};
}
