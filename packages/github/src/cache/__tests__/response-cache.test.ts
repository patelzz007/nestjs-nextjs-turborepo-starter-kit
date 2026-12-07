import { describe, expect, it, vi } from "vitest";

import { GithubResponseCache, type GithubResponseCacheDependencies } from "../response-cache";

const FRESH_MS = 1_000;
const STALE_FALLBACK_MS = 10_000;
const MAX_ENTRIES = 10;
const START = 1_800_000_000_000;

/** The product's "GitHub is having a bad moment" error, as its transient test sees it. */
class GithubDownError extends Error {}

/** A failure about the repository itself — never answered from a stale copy. */
class RepositoryGoneError extends Error {}

interface Harness {
	readonly cache: GithubResponseCache<string>;
	readonly clock: { now: number };
	readonly warnings: string[];
}

function setup(): Harness {
	const clock = { now: START };
	const warnings: string[] = [];
	const dependencies: GithubResponseCacheDependencies = {
		clock: { nowEpochMs: (): number => clock.now },
		log: {
			warn: (message: string): void => {
				warnings.push(message);
			},
		},
		isTransientFailure: (error: Error): boolean => error instanceof GithubDownError,
	};
	return { cache: new GithubResponseCache<string>({ freshMs: FRESH_MS, staleFallbackMs: STALE_FALLBACK_MS, maxEntries: MAX_ENTRIES }, dependencies), clock, warnings };
}

function cacheable(value: string): () => Promise<string> {
	return (): Promise<string> => Promise.resolve(value);
}

function failing(error: Error): () => Promise<string> {
	return (): Promise<string> => Promise.reject(error);
}

describe("GithubResponseCache", () => {
	it("serves a fresh answer without loading again", async () => {
		const { cache, clock } = setup();
		const load = vi.fn(cacheable("first"));

		await cache.read("key", load);
		clock.now += FRESH_MS - 1;

		expect(await cache.read("key", cacheable("second"))).toBe("first");
		expect(load).toHaveBeenCalledTimes(1);
	});

	it("loads again once the answer is no longer fresh", async () => {
		const { cache, clock } = setup();

		await cache.read("key", cacheable("first"));
		clock.now += FRESH_MS;

		expect(await cache.read("key", cacheable("second"))).toBe("second");
	});

	it("keeps keys apart", async () => {
		const { cache } = setup();

		await cache.read("a", cacheable("for a"));

		expect(await cache.read("b", cacheable("for b"))).toBe("for b");
	});

	it("shares one load between concurrent misses of the same key", async () => {
		const { cache } = setup();
		let resolveLoad: (value: string) => void = (): void => undefined;
		const load = vi.fn(
			(): Promise<string> =>
				new Promise<string>((resolve): void => {
					resolveLoad = resolve;
				}),
		);

		const first = cache.read("key", load);
		const second = cache.read("key", load);
		resolveLoad("shared");

		expect(await Promise.all([first, second])).toEqual(["shared", "shared"]);
		expect(load).toHaveBeenCalledTimes(1);
	});

	it("loads again after a failed single-flight load instead of replaying the failure", async () => {
		const { cache } = setup();

		await expect(cache.read("key", failing(new GithubDownError("timeout")))).rejects.toBeInstanceOf(GithubDownError);

		expect(await cache.read("key", cacheable("recovered"))).toBe("recovered");
	});

	it("serves the stale answer, and warns about it, while GitHub is having a bad moment", async () => {
		const { cache, clock, warnings } = setup();

		await cache.read("key", cacheable("stale"));
		clock.now += FRESH_MS + STALE_FALLBACK_MS - 1;

		expect(await cache.read("key", failing(new GithubDownError("rate-limited")))).toBe("stale");
		expect(warnings).toEqual([`Serving the cached GitHub answer for key (stored ${String(FRESH_MS + STALE_FALLBACK_MS - 1)} ms ago): rate-limited`]);
	});

	it("does not stand in for a failure that is about the repository itself", async () => {
		const { cache, clock } = setup();
		const gone = new RepositoryGoneError();

		await cache.read("key", cacheable("stale"));
		clock.now += FRESH_MS;

		await expect(cache.read("key", failing(gone))).rejects.toBe(gone);
	});

	it("passes on an Error-shaped value that is not an Error instance untouched, even with a stale copy", async () => {
		const { cache, clock } = setup();
		// What a library throwing a plain object (or an Error from another realm) delivers: the shape, not the class.
		const thrown: Error = { name: "GithubDownError", message: "looks transient" };

		await cache.read("key", cacheable("stale"));
		clock.now += FRESH_MS;

		await expect(cache.read("key", failing(thrown))).rejects.toBe(thrown);
	});

	it("fails once the stale fallback window has passed", async () => {
		const { cache, clock } = setup();
		const unavailable = new GithubDownError("unreachable");

		await cache.read("key", cacheable("too old"));
		clock.now += FRESH_MS + STALE_FALLBACK_MS + 1;

		await expect(cache.read("key", failing(unavailable))).rejects.toBe(unavailable);
	});

	describe("invalidate", () => {
		it("drops only the answers it matches, so the next read of those asks GitHub again", async () => {
			const { cache } = setup();
			await cache.read("pr-7:detail", cacheable("old detail"));
			await cache.read("pr-9:detail", cacheable("other"));

			cache.invalidate((key: string): boolean => key.startsWith("pr-7:"));

			expect(await cache.read("pr-7:detail", cacheable("new detail"))).toBe("new detail");
			const untouched = vi.fn(cacheable("reloaded"));
			expect(await cache.read("pr-9:detail", untouched)).toBe("other");
			expect(untouched).not.toHaveBeenCalled();
		});

		it("answers a read that was on its way to GitHub, but does not keep what may predate the change", async () => {
			const { cache } = setup();
			let finishOldRead: (value: string) => void = (): void => undefined;
			const oldRead = cache.read(
				"pr-7:detail",
				(): Promise<string> =>
					new Promise<string>((resolve): void => {
						finishOldRead = resolve;
					}),
			);

			cache.invalidate((key: string): boolean => key.startsWith("pr-7:"));
			const newRead = cache.read("pr-7:detail", cacheable("after the change"));
			finishOldRead("before the change");

			expect(await oldRead).toBe("before the change");
			expect(await newRead).toBe("after the change");
			// The newer answer is the one kept.
			const reload = vi.fn(cacheable("unused"));
			expect(await cache.read("pr-7:detail", reload)).toBe("after the change");
			expect(reload).not.toHaveBeenCalled();
		});
	});
});
