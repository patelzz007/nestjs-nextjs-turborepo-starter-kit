import { afterEach, describe, expect, it, vi } from "vitest";

import { probeWithTimeout } from "../probe-with-timeout";

/** A short deadline for the fake clock. */
const DEADLINE_MS = 50;

describe("probeWithTimeout", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("answers the probe's own result when it settles in time", async () => {
		await expect(probeWithTimeout(() => Promise.resolve(true), DEADLINE_MS)).resolves.toBe(true);
		await expect(probeWithTimeout(() => Promise.resolve(false), DEADLINE_MS)).resolves.toBe(false);
	});

	it("answers false when the probe rejects", async () => {
		await expect(probeWithTimeout(() => Promise.reject(new Error("down")), DEADLINE_MS)).resolves.toBe(false);
	});

	it("answers false at the deadline when the probe never settles, and leaves no timer behind", async () => {
		vi.useFakeTimers();
		const pending = probeWithTimeout(() => new Promise<boolean>(() => undefined), DEADLINE_MS);

		await vi.advanceTimersByTimeAsync(DEADLINE_MS);

		await expect(pending).resolves.toBe(false);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("clears its timer when the probe answers first", async () => {
		vi.useFakeTimers();

		await expect(probeWithTimeout(() => Promise.resolve(true), DEADLINE_MS)).resolves.toBe(true);
		expect(vi.getTimerCount()).toBe(0);
	});
});
