import { describe, expect, it } from "vitest";

import type { OutboxLogEntry } from "../outbox-ports";
import { OutboxRetention, type OutboxRetentionPolicy, type SettledOutboxStatus } from "../outbox-retention";

const NOW = 10_000_000;
const POLICY: OutboxRetentionPolicy = { publishedRetentionMs: 1_000, deadLetterRetentionMs: 5_000, purge: { batchSize: 2, timeBudgetMs: 60_000 } };

interface Logged {
	readonly level: "log" | "warn";
	readonly entry: OutboxLogEntry;
}

/** A store holding `counts` deletable rows per status, recording every delete. */
function storeWith(
	counts: Record<SettledOutboxStatus, number>,
	calls: string[],
): { deleteSettledBefore: (status: SettledOutboxStatus, cutoff: number, batchSize: number) => Promise<number> } {
	const left = { ...counts };
	return {
		deleteSettledBefore: (status: SettledOutboxStatus, cutoff: number, batchSize: number): Promise<number> => {
			calls.push(`${status} ${String(cutoff)} ${String(batchSize)}`);
			const deleted = Math.min(batchSize, left[status]);
			left[status] -= deleted;
			return Promise.resolve(deleted);
		},
	};
}

function retentionWith(counts: Record<SettledOutboxStatus, number>, calls: string[], logged: Logged[], now: () => number = (): number => NOW): OutboxRetention {
	return new OutboxRetention({
		store: storeWith(counts, calls),
		policy: POLICY,
		logger: {
			log: (entry: OutboxLogEntry): void => {
				logged.push({ level: "log", entry });
			},
			warn: (entry: OutboxLogEntry): void => {
				logged.push({ level: "warn", entry });
			},
		},
		now,
	});
}

describe("OutboxRetention", () => {
	it("purges published rows past their window, then dead letters past theirs, and logs every field flat", async () => {
		const calls: string[] = [];
		const logged: Logged[] = [];

		const summary = await retentionWith({ PUBLISHED: 3, FAILED: 0 }, calls, logged).purgeSettled();

		expect(calls).toStrictEqual([`PUBLISHED ${String(NOW - 1_000)} 2`, `PUBLISHED ${String(NOW - 1_000)} 2`, `FAILED ${String(NOW - 5_000)} 2`]);
		expect(summary.published).toMatchObject({ deleted: 3, batches: 2, stoppedBy: "drained", cutoffEpochMs: NOW - 1_000 });
		expect(logged).toStrictEqual([
			{
				level: "log",
				entry: {
					event: "outbox.retention_summary",
					publishedDeleted: 3,
					publishedBatches: 2,
					publishedDurationMs: 0,
					publishedStoppedBy: "drained",
					publishedCutoffEpochMs: NOW - 1_000,
					deadLetteredDeleted: 0,
					deadLetteredBatches: 1,
					deadLetteredDurationMs: 0,
					deadLetteredStoppedBy: "drained",
					deadLetteredCutoffEpochMs: NOW - 5_000,
				},
			},
		]);
	});

	it("warns when a dead letter was deleted", async () => {
		const logged: Logged[] = [];

		await retentionWith({ PUBLISHED: 0, FAILED: 1 }, [], logged).purgeSettled();

		expect(logged.map((line) => line.level)).toStrictEqual(["warn"]);
	});

	it("warns when a run stops on its time budget", async () => {
		const logged: Logged[] = [];
		let clock = NOW;
		// Every read of the clock moves it past the budget, so the second batch never starts.
		const ticking = (): number => {
			clock += POLICY.purge.timeBudgetMs;
			return clock;
		};

		const summary = await retentionWith({ PUBLISHED: 10, FAILED: 0 }, [], logged, ticking).purgeSettled();

		expect(summary.published.stoppedBy).toBe("time_budget");
		expect(logged.map((line) => line.level)).toStrictEqual(["warn"]);
	});
});
