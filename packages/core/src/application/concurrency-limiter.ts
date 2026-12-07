// ============================================
// @kit/core concurrency-limiter.ts — at most N tasks at once, the rest wait their turn
// ============================================
// A first-in, first-out gate for work that holds a scarce resource (a pooled database connection).
// Waiting here costs nothing; waiting inside the resource does (a transaction that cannot get a
// connection within Prisma's `maxWait` fails). The async context of each caller (its RLS session,
// its request) travels with its own task, so a queued task runs exactly as if it had not waited.

/**
 * A FIFO gate: at most `limit` tasks run at once; the rest wait their turn, in order.
 *
 * **How to use:** `const gate = new ConcurrencyLimiter(8); await gate.run(() => transaction(…))`.
 * **Where to use:** in front of a scarce pooled resource (database connections, a provider's rate).
 * **Design:** counting semaphore with a FIFO queue (fair; a released slot is handed on, never raced for).
 */
export class ConcurrencyLimiter {
	/** The most tasks that may run at once. */
	public readonly limit: number;
	private _active = 0;
	private readonly _waiting: (() => void)[] = [];

	/**
	 * Sets the limit; anything but a whole number of at least 1 is refused.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** where the guarded resource is created.
	 * **Design:** fail-fast constructor.
	 */
	public constructor(limit: number) {
		if (!Number.isInteger(limit) || limit < 1) {
			throw new RangeError(`A concurrency limit is a whole number of at least 1 (got ${String(limit)})`);
		}
		this.limit = limit;
	}

	/**
	 * How many tasks are running now (at most {@link limit}).
	 *
	 * **How to use:** `metrics.gauge("db.gate.running", gate.running)`.
	 * **Where to use:** metrics and tests.
	 * **Design:** read-only query.
	 */
	public get running(): number {
		return this._active;
	}

	/**
	 * How many tasks are waiting for a turn.
	 *
	 * **How to use:** `metrics.gauge("db.gate.queued", gate.queued)`.
	 * **Where to use:** metrics and tests.
	 * **Design:** read-only query.
	 */
	public get queued(): number {
		return this._waiting.length;
	}

	/**
	 * Runs `work` once fewer than {@link limit} tasks are running; settles as `work` settles.
	 *
	 * **How to use:** `const result = await gate.run(() => work())`.
	 * **Where to use:** around each use of the guarded resource.
	 * **Design:** acquire / try / finally release (the slot is always returned).
	 */
	public async run<T>(work: () => Promise<T>): Promise<T> {
		await this.acquire();
		try {
			return await work();
		} finally {
			this.release();
		}
	}

	/**
	 * Takes a free slot at once, or waits in line for one.
	 *
	 * **Design:** private semaphore acquire.
	 */
	private acquire(): Promise<void> {
		if (this._active < this.limit) {
			this._active += 1;
			return Promise.resolve();
		}
		return new Promise((resolve): void => {
			this._waiting.push(resolve);
		});
	}

	/**
	 * Hands the slot straight to the next waiting task (so `active` never dips and a newcomer cannot jump the queue).
	 *
	 * **Design:** private semaphore release (direct hand-off keeps FIFO fairness).
	 */
	private release(): void {
		const next: (() => void) | undefined = this._waiting.shift();
		if (next === undefined) {
			this._active -= 1;
			return;
		}
		next();
	}
}
