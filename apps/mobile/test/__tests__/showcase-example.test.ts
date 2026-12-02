import { act } from "@testing-library/react-native";

import { advanceOneStep, fakePlayOutClock, FRAME_MS, runOut } from "../showcase-example";

/** A timer that sets itself again every `everyMs`, as a looping animation's frame does in Reanimated's Jest mock. */
function loopEvery(everyMs: number): { readonly ticks: () => number } {
	let ticks = 0;
	const tick = (): void => {
		ticks += 1;
		setTimeout(tick, everyMs);
	};
	setTimeout(tick, everyMs);
	return { ticks: (): number => ticks };
}

beforeEach((): void => {
	fakePlayOutClock();
});

afterEach((): void => {
	jest.clearAllTimers();
	jest.useRealTimers();
});

describe("fakePlayOutClock", () => {
	it("leaves no pending timer behind an act, so a play-out can see that a run has ended", async () => {
		// An update as a render makes one: React's act queues its microtask once the callback has run.
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});

		expect(jest.getTimerCount()).toBe(0);
	});

	it("still fakes the clock and its timers", () => {
		const fired = jest.fn();
		setTimeout(fired, 1_000);

		jest.advanceTimersByTime(999);
		expect(fired).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1);
		expect(fired).toHaveBeenCalledTimes(1);
	});
});

describe("advanceOneStep", () => {
	it("moves at least one display frame when the next timer is sooner (a 1 ms animation loop)", () => {
		const loop = loopEvery(1);
		const startedAt = jest.now();

		advanceOneStep();

		expect(jest.now() - startedAt).toBe(FRAME_MS);
		// Every frame of the loop inside that window ran, so the animation is where a screen would show it.
		expect(loop.ticks()).toBe(FRAME_MS);
	});

	it("moves exactly to a timer that is one frame away", () => {
		const fired = jest.fn();
		setTimeout(fired, FRAME_MS);
		const startedAt = jest.now();

		advanceOneStep();

		expect(jest.now() - startedAt).toBe(FRAME_MS);
		expect(fired).toHaveBeenCalledTimes(1);
	});

	it("moves only to the next timer when it is further than a frame, so a slower run steps once per render", () => {
		const first = jest.fn();
		const second = jest.fn();
		setTimeout(first, 160);
		setTimeout(second, 320);
		const startedAt = jest.now();

		advanceOneStep();

		expect(jest.now() - startedAt).toBe(160);
		expect(first).toHaveBeenCalledTimes(1);
		expect(second).not.toHaveBeenCalled();
	});

	it("still moves one frame when no timer is pending", () => {
		const startedAt = jest.now();

		advanceOneStep();

		expect(jest.now() - startedAt).toBe(FRAME_MS);
	});
});

describe("runOut", () => {
	it("stops once no timer is left, without spending the rest of the budget", async () => {
		const done = jest.fn();
		setTimeout(done, 100);
		const startedAt = jest.now();

		await runOut(10_000);

		expect(done).toHaveBeenCalledTimes(1);
		expect(jest.now() - startedAt).toBe(100);
	});

	it("stops at the budget when a loop never ends, one frame per step", async () => {
		const loop = loopEvery(1);
		const startedAt = jest.now();

		await runOut(FRAME_MS * 10);

		expect(jest.now() - startedAt).toBe(FRAME_MS * 10);
		expect(loop.ticks()).toBe(FRAME_MS * 10);
		expect(jest.getTimerCount()).toBe(1);
	});

	it("does nothing when nothing is pending", async () => {
		const startedAt = jest.now();

		await runOut(10_000);

		expect(jest.now()).toBe(startedAt);
	});
});
