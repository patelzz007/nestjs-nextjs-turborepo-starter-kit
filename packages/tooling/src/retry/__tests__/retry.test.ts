import { describe, expect, it, vi } from "vitest";

import { runWithRetries, type RetryDependencies } from "../retry.ts";

const POLICY = { attempts: 3, delayMs: 10_000, label: "pnpm install --frozen-lockfile" };

/** A command that ends with each of `statuses` in turn, a sleep that only records, and the log's lines. */
function machine(statuses: readonly (number | null)[]): RetryDependencies & { readonly lines: string[]; readonly sleeps: number[] } {
	const lines: string[] = [];
	const sleeps: number[] = [];
	const run = vi.fn<() => number | null>();
	for (const status of statuses) {
		run.mockReturnValueOnce(status);
	}
	return {
		lines,
		sleeps,
		run,
		sleep: (ms: number): Promise<void> => {
			sleeps.push(ms);
			return Promise.resolve();
		},
		log: (line: string): void => {
			lines.push(line);
		},
	};
}

describe("runWithRetries", () => {
	it("runs the command once when it succeeds, and says nothing", async () => {
		const deps = machine([0]);

		await expect(runWithRetries(POLICY, deps)).resolves.toStrictEqual({ succeeded: true, status: 0, tries: 1 });
		expect(deps.lines).toStrictEqual([]);
		expect(deps.sleeps).toStrictEqual([]);
	});

	it("warns, waits and tries again after a failure, and stops at the first success", async () => {
		const deps = machine([1, 0]);

		await expect(runWithRetries(POLICY, deps)).resolves.toStrictEqual({ succeeded: true, status: 0, tries: 2 });
		expect(deps.lines).toStrictEqual(["::warning title=Retrying an install::pnpm install --frozen-lockfile failed (try 1 of 3, exit 1); trying again in 10 s"]);
		expect(deps.sleeps).toStrictEqual([10_000]);
	});

	it("gives up after the last try, without waiting after it, and reports the last exit status", async () => {
		const deps = machine([1, null, 2]);

		await expect(runWithRetries(POLICY, deps)).resolves.toStrictEqual({ succeeded: false, status: 2, tries: 3 });
		expect(deps.lines).toStrictEqual([
			"::warning title=Retrying an install::pnpm install --frozen-lockfile failed (try 1 of 3, exit 1); trying again in 10 s",
			"::warning title=Retrying an install::pnpm install --frozen-lockfile failed (try 2 of 3, exit null); trying again in 10 s",
			"::error title=Install failed::pnpm install --frozen-lockfile failed 3 times (last exit 2)",
		]);
		expect(deps.sleeps).toStrictEqual([10_000, 10_000]);
	});

	it("tries once when told to, with no retry at all", async () => {
		const deps = machine([1]);

		await expect(runWithRetries({ ...POLICY, attempts: 1 }, deps)).resolves.toStrictEqual({ succeeded: false, status: 1, tries: 1 });
		expect(deps.sleeps).toStrictEqual([]);
	});
});
