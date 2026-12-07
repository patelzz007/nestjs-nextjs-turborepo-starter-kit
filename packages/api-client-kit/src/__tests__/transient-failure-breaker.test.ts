import { afterEach, describe, expect, it, vi } from "vitest";

import { createTransientFailureBreaker, type TransientFailureBreakerOptions } from "../transient-failure-breaker";

const COOLDOWN_MS = 1_000;

/** A breaker on a clock the test moves. */
function breaker(options: Partial<TransientFailureBreakerOptions> = {}): {
	readonly clock: { now: number };
	readonly breaker: ReturnType<typeof createTransientFailureBreaker>;
} {
	const clock = { now: 0 };
	return {
		clock,
		breaker: createTransientFailureBreaker({ cooldownMs: COOLDOWN_MS, circuitThreshold: 3, circuitWindowMs: 5_000, maxTrackedKeys: 10, now: () => clock.now, ...options }),
	};
}

afterEach((): void => {
	vi.useRealTimers();
});

describe("createTransientFailureBreaker", () => {
	it("cools down a key that failed, for exactly the cooldown, and leaves other keys alone", () => {
		const { clock, breaker: subject } = breaker();

		subject.recordTransientFailure("GET /me");

		expect(subject.isCoolingDown("GET /me")).toBe(true);
		expect(subject.isCoolingDown("GET /rewards")).toBe(false);
		clock.now = COOLDOWN_MS - 1;
		expect(subject.isCoolingDown("GET /me")).toBe(true);
		clock.now = COOLDOWN_MS;
		expect(subject.isCoolingDown("GET /me")).toBe(false);
	});

	it("opens the circuit for every key once enough keys failed inside the window, and closes it after the cooldown", () => {
		const { clock, breaker: subject } = breaker();

		subject.recordTransientFailure("a");
		subject.recordTransientFailure("b");
		expect(subject.isCoolingDown("untouched")).toBe(false);
		subject.recordTransientFailure("c");

		expect(subject.isCoolingDown("untouched")).toBe(true);
		clock.now = COOLDOWN_MS;
		expect(subject.isCoolingDown("untouched")).toBe(false);
	});

	it("does not open the circuit for failures spread wider than the window", () => {
		const { clock, breaker: subject } = breaker();

		subject.recordTransientFailure("a");
		clock.now = 3_000;
		subject.recordTransientFailure("b");
		clock.now = 6_000;
		subject.recordTransientFailure("c");

		expect(subject.isCoolingDown("untouched")).toBe(false);
	});

	it("closes the circuit and forgets the key once a call settles", () => {
		const { breaker: subject } = breaker({ circuitThreshold: 1 });

		subject.recordTransientFailure("a");
		expect(subject.isCoolingDown("b")).toBe(true);
		subject.recordSettled("a");

		expect(subject.isCoolingDown("a")).toBe(false);
		expect(subject.isCoolingDown("b")).toBe(false);
	});

	it("forgets everything on reset", () => {
		const { breaker: subject } = breaker({ circuitThreshold: 1 });

		subject.recordTransientFailure("a");
		subject.reset();

		expect(subject.isCoolingDown("a")).toBe(false);
		expect(subject.isCoolingDown("b")).toBe(false);
	});

	it("drops keys past their cooldown, and the oldest keys past the tracking limit", () => {
		const { clock, breaker: subject } = breaker({ maxTrackedKeys: 2, circuitThreshold: 100 });

		subject.recordTransientFailure("expired");
		clock.now = COOLDOWN_MS + 1;
		subject.recordTransientFailure("oldest");
		subject.recordTransientFailure("middle");
		subject.recordTransientFailure("newest");

		expect(subject.isCoolingDown("expired")).toBe(false);
		expect(subject.isCoolingDown("oldest")).toBe(false);
		expect(subject.isCoolingDown("middle")).toBe(true);
		expect(subject.isCoolingDown("newest")).toBe(true);
	});

	it("reads the real clock at call time when given none", () => {
		vi.useFakeTimers({ now: 0 });
		const subject = createTransientFailureBreaker({ cooldownMs: COOLDOWN_MS, circuitThreshold: 5, circuitWindowMs: 5_000, maxTrackedKeys: 10 });

		subject.recordTransientFailure("a");
		expect(subject.isCoolingDown("a")).toBe(true);
		vi.setSystemTime(COOLDOWN_MS);
		expect(subject.isCoolingDown("a")).toBe(false);
	});
});
