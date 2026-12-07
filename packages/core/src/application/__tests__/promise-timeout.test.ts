import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { rejectAfter } from "../promise-timeout";

const TIMEOUT_MS = 5_000;

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("rejectAfter", () => {
	it("rejects with the given error once the time is up, and not before", async () => {
		const error = new Error("timed out");
		const settled = vi.fn<() => void>();
		const timeout = rejectAfter<string>(TIMEOUT_MS, error);
		timeout.catch(settled);

		await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
		expect(settled).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		await expect(timeout).rejects.toBe(error);
	});

	it("loses a race against work that finishes first", async () => {
		const winner = Promise.race([Promise.resolve("done"), rejectAfter<string>(TIMEOUT_MS, new Error("late"))]);

		await expect(winner).resolves.toBe("done");
	});
});
