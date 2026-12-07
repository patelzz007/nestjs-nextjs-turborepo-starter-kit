// ============================================
// probe-with-timeout.ts - one probe that can never hang a health answer
// ============================================
// Design: Decorator (wraps a probe with a deadline and turns a rejection into `false`); pure, no shared state.

/** Upper bound for any single probe — a hung dependency must not hang the health answer. */
export const HEALTH_PROBE_TIMEOUT_MS = 2_000;

/**
 * Runs `probe`, answering `false` when it rejects or does not settle within `timeoutMs`. The timer is always cleared.
 *
 * **How to use:** `await probeWithTimeout(() => indicator.isHealthy(), HEALTH_PROBE_TIMEOUT_MS)`.
 * **Where to use:** any readiness or liveness check that calls a dependency.
 * **Design:** Decorator — adds a deadline and error-to-`false` mapping around any probe (OCP: the probe is unchanged).
 */
export async function probeWithTimeout(probe: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
	let timer: NodeJS.Timeout | undefined;
	const timeout = new Promise<boolean>((resolve: (value: boolean) => void): void => {
		timer = setTimeout((): void => {
			resolve(false);
		}, timeoutMs);
	});
	try {
		return await Promise.race([probe().catch((): boolean => false), timeout]);
	} finally {
		clearTimeout(timer);
	}
}
