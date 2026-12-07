/**
 * The runs a timer has started and that have not finished yet: an interval sweep, a retry, a buffer flush.
 *
 * `setInterval` fires and forgets, so nothing would wait for a run still working when the application shuts
 * down, and the connections it uses close under it (ADR 095). A scheduler routes each run through
 * {@link track} and, once its timers are stopped, awaits {@link settled} in `beforeApplicationShutdown`.
 *
 * **How to use:** `setInterval(() => void work.track(() => sweep()), ms)`; on shutdown `clearInterval(…); await work.settled()`.
 * **Where to use:** every scheduler or buffer that starts work from a timer.
 * **Design:** tracking set of promises (graceful shutdown without cancelling work midway).
 */
export class InFlightWork {
	private readonly _running = new Set<Promise<void>>();

	/**
	 * How many runs are still working.
	 *
	 * **How to use:** `expect(work.size).toBe(0)`.
	 * **Where to use:** tests and diagnostics.
	 * **Design:** read-only query.
	 */
	public get size(): number {
		return this._running.size;
	}

	/**
	 * Starts `work` and remembers it until it settles. The caller gets the run's own result or error.
	 *
	 * **How to use:** `await work.track(() => sweepOnce())`.
	 * **Where to use:** every timer-started run.
	 * **Design:** transparent decorator over the run (result and error pass through unchanged).
	 */
	public track<T>(work: () => Promise<T>): Promise<T> {
		const run: Promise<T> = work();
		const settled: Promise<void> = run.then(
			(): undefined => undefined,
			(): undefined => undefined,
		);
		const tracked: Promise<void> = settled.then((): void => {
			this._running.delete(tracked);
		});
		this._running.add(tracked);
		return run;
	}

	/**
	 * Resolves once every run has settled, including runs started while it waited. Never rejects.
	 *
	 * **How to use:** `await work.settled()` in `beforeApplicationShutdown`.
	 * **Where to use:** shutdown hooks, after the timers are stopped.
	 * **Design:** drain loop (re-checks until the set stays empty).
	 */
	public async settled(): Promise<void> {
		while (this._running.size > 0) {
			await Promise.all(this._running);
		}
	}
}
