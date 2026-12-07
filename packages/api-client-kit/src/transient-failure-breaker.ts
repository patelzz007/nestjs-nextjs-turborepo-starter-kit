// ============================================
// transient-failure-breaker.ts - one cooldown model for every refresh
// ============================================
// Runtime-neutral (no browser, Node or framework APIs), so a client-side
// refresh cooldown (`refresh-policy.ts`: one key, one session) and a server
// proxy that refreshes for many sessions from one process share it.
//
// Two separate questions, two separate answers:
// - "Did THIS session's refresh just fail transiently?" → a per-key cooldown.
//   One member's failing refresh never delays another member's (the proxy
//   serves every user from one process).
// - "Is the API down?" → a circuit that opens only after `circuitThreshold`
//   transient failures (across keys) inside `circuitWindowMs`, and then skips
//   every refresh for `cooldownMs` — a dead API is not hammered.
// A dead SESSION (401/403) is not a transient failure: it settles the key.
//
// Design: SRP — remembers failures and answers "skip?", never makes the call;
// Encapsulation — the maps live in the closure, reachable only through the
// four operations; DIP — the clock is injected.

/** How a {@link TransientFailureBreaker} is tuned. */
export interface TransientFailureBreakerOptions {
	/** How long a key (and an open circuit) waits after a transient failure. */
	readonly cooldownMs: number;
	/** Transient failures (any keys) inside `circuitWindowMs` that open the circuit. `1` = any failure opens it (one-key callers). */
	readonly circuitThreshold: number;
	readonly circuitWindowMs: number;
	/** Upper bound of tracked keys, so the map cannot grow without limit in a long-lived process. */
	readonly maxTrackedKeys: number;
	/** Clock (epoch ms) — `Date.now` by default, a fake in tests. */
	readonly now?: (() => number) | undefined;
}

/** A per-key cooldown plus a whole-API circuit — see the file header. */
export interface TransientFailureBreaker {
	/** True while `key` (or the whole circuit) is cooling down: skip the call. */
	readonly isCoolingDown: (key: string) => boolean;
	/** The call for `key` failed transiently (network, timeout, 5xx). */
	readonly recordTransientFailure: (key: string) => void;
	/** The call for `key` reached a verdict (success or a dead session): forget its cooldown and close the circuit. */
	readonly recordSettled: (key: string) => void;
	readonly reset: () => void;
}

/**
 * A new breaker with its own (empty) memory.
 *
 * **How to use:** `const breaker = createTransientFailureBreaker({ cooldownMs: 30_000, circuitThreshold: 5,
 * circuitWindowMs: 10_000, maxTrackedKeys: 1_000 });` then, per call: skip when `breaker.isCoolingDown(key)`, else
 * call and report `recordTransientFailure(key)` or `recordSettled(key)`.
 * **Where to use:** wherever one process refreshes (or calls) on behalf of one or many sessions and must not hammer a
 * dead dependency — `createRefreshCooldown` (one key) and a server route proxy (one key per session).
 * **Design:** Factory — returns the {@link TransientFailureBreaker} interface, hiding the state; SRP and DIP as in
 * the file header.
 */
export function createTransientFailureBreaker(options: TransientFailureBreakerOptions): TransientFailureBreaker {
	// Read `Date.now` at call time (never a captured reference), so a replaced clock is honoured.
	const now: () => number = options.now ?? ((): number => Date.now());
	const failedAt = new Map<string, number>();
	let recentFailures: number[] = [];
	let circuitOpenedAt: number | null = null;

	const isRecent = (at: number, windowMs: number): boolean => now() - at < windowMs;

	const prune = (): void => {
		for (const [key, at] of failedAt) {
			if (!isRecent(at, options.cooldownMs)) failedAt.delete(key);
		}
		// Map iteration is insertion order: the oldest entries go first.
		for (const key of failedAt.keys()) {
			if (failedAt.size <= options.maxTrackedKeys) break;
			failedAt.delete(key);
		}
	};

	return {
		isCoolingDown: (key: string): boolean => {
			if (circuitOpenedAt !== null && isRecent(circuitOpenedAt, options.cooldownMs)) return true;
			const at: number | undefined = failedAt.get(key);
			return at !== undefined && isRecent(at, options.cooldownMs);
		},
		recordTransientFailure: (key: string): void => {
			const at: number = now();
			failedAt.delete(key);
			failedAt.set(key, at);
			recentFailures = [...recentFailures.filter((failure: number): boolean => isRecent(failure, options.circuitWindowMs)), at];
			if (recentFailures.length >= options.circuitThreshold) {
				circuitOpenedAt = at;
			}
			prune();
		},
		recordSettled: (key: string): void => {
			failedAt.delete(key);
			recentFailures = [];
			circuitOpenedAt = null;
		},
		reset: (): void => {
			failedAt.clear();
			recentFailures = [];
			circuitOpenedAt = null;
		},
	};
}
