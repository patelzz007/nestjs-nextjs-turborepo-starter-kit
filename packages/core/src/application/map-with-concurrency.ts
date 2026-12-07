// ============================================
// application/map-with-concurrency.ts - a bounded parallel map
// ============================================
// Design: SRP — scheduling only (the task is the caller's); a fixed pool of workers drains one shared queue.

import { CaughtValueSchema } from "../contracts/caught-value";
import { normalizeCaughtError } from "./errors/caught-error";

/** The smallest pool that makes progress. */
const MIN_CONCURRENCY = 1;

/**
 * Maps `items` through `task` with at most `limit` tasks running at once, and
 * returns the results in the items' order. Every started task is awaited: on
 * failure, no new task starts, the running ones finish, and the first failure
 * (in item order) is rethrown — never a rejection with work still running.
 *
 * **How to use:** `const thumbnails = await mapWithConcurrency(images, 4, (image) => render(image));`.
 * **Where to use:** CPU- or I/O-heavy batches (image rendering, uploads) where running all at once oversubscribes
 * the machine and one at a time leaves it idle.
 * **Design:** SRP — scheduling only; the result order is the input order (no caller re-sorts), and a failure never
 * leaves work running behind the caller's back.
 */
export async function mapWithConcurrency<TItem, TResult>(items: readonly TItem[], limit: number, task: (item: TItem, index: number) => Promise<TResult>): Promise<TResult[]> {
	if (!Number.isInteger(limit) || limit < MIN_CONCURRENCY) {
		throw new RangeError(`mapWithConcurrency needs a positive whole limit, got ${String(limit)}`);
	}
	const results = new Map<number, TResult>();
	const failures = new Map<number, Error>();
	const queue = [...items.entries()];

	const worker = async (): Promise<void> => {
		for (let entry = queue.shift(); entry !== undefined && failures.size === 0; entry = queue.shift()) {
			const [index, item] = entry;
			await task(item, index)
				.then((result) => {
					results.set(index, result);
				})
				.catch((error: unknown) => {
					// A value the schema does not recognise arrives as `undefined` and is named as such.
					failures.set(index, normalizeCaughtError(CaughtValueSchema.safeParse(error).data));
				});
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));

	const [firstFailure] = [...failures.entries()].sort(([left], [right]) => left - right);
	if (firstFailure !== undefined) {
		const [, error] = firstFailure;
		throw error;
	}
	return [...results.entries()].sort(([left], [right]) => left - right).map(([, result]) => result);
}
