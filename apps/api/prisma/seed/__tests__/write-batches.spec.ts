import { describe, expect, it } from "vitest";

import { SEED_WRITE_CONCURRENCY, writeInBatches } from "../write-batches";

/** Rows the batching tests write (more than two batches of three, with a remainder). */
const ROWS: readonly number[] = Array.from({ length: 8 }, (_slot, index) => index);
const SMALL_BATCH = 3;

describe("writeInBatches", () => {
	it("writes every row once, in order, and returns the count", async () => {
		const written: number[] = [];
		await expect(writeInBatches(ROWS, (row) => Promise.resolve(written.push(row)), SMALL_BATCH)).resolves.toBe(ROWS.length);
		expect(written).toEqual([...ROWS]);
	});

	it("never has more than `concurrency` writes in flight, and finishes a batch before starting the next", async () => {
		let inFlight = 0;
		let peak = 0;
		const started: number[] = [];
		await writeInBatches(
			ROWS,
			async (row) => {
				started.push(row);
				inFlight += 1;
				peak = Math.max(peak, inFlight);
				await Promise.resolve();
				inFlight -= 1;
			},
			SMALL_BATCH,
		);
		expect(peak).toBe(SMALL_BATCH);
		expect(started).toEqual([...ROWS]);
	});

	it("writes nothing for no rows, and uses the default concurrency when none is given", async () => {
		await expect(writeInBatches([], () => Promise.resolve(true))).resolves.toBe(0);
		let peak = 0;
		let inFlight = 0;
		const many = Array.from({ length: SEED_WRITE_CONCURRENCY * 2 }, (_slot, index) => index);
		await writeInBatches(many, async () => {
			inFlight += 1;
			peak = Math.max(peak, inFlight);
			await Promise.resolve();
			inFlight -= 1;
		});
		expect(peak).toBe(SEED_WRITE_CONCURRENCY);
	});

	it("rejects a concurrency that is not a positive integer", async () => {
		await expect(writeInBatches(ROWS, () => Promise.resolve(1), 0)).rejects.toThrow(RangeError);
		await expect(writeInBatches(ROWS, () => Promise.resolve(1), 1.5)).rejects.toThrow("positive integer");
	});

	it("passes a failed write's error to the caller", async () => {
		await expect(writeInBatches(ROWS, (row) => (row === SMALL_BATCH ? Promise.reject(new Error("row 3 failed")) : Promise.resolve(row)), SMALL_BATCH)).rejects.toThrow(
			"row 3 failed",
		);
	});
});
