import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRefreshCooldown, createSingleFlightRefresh, RefreshResultSchema, type RefreshCall, type RefreshResult } from "../refresh-policy";

const COOLDOWN_MS = 30_000;

function refreshMock(results: RefreshResult[]): ReturnType<typeof vi.fn<RefreshCall>> {
	const mock = vi.fn<RefreshCall>();
	for (const result of results) {
		mock.mockImplementationOnce(() => Promise.resolve(result));
	}
	return mock;
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("createRefreshCooldown", () => {
	it("reports ok when the underlying refresh succeeds", async () => {
		const underlying = refreshMock(["ok"]);
		const onRefresh = createRefreshCooldown(underlying);

		await expect(onRefresh()).resolves.toBe("ok");
		expect(underlying).toHaveBeenCalledTimes(1);
	});

	it("reports transient on a transient failure and short-circuits follow-ups within the cooldown window as transient", async () => {
		const underlying = refreshMock(["transient", "ok"]);
		const onRefresh = createRefreshCooldown(underlying);

		await expect(onRefresh()).resolves.toBe("transient");
		await expect(onRefresh()).resolves.toBe("transient");
		expect(underlying).toHaveBeenCalledTimes(1);
	});

	it("allows a fresh attempt after the cooldown window expires", async () => {
		const underlying = refreshMock(["transient", "ok"]);
		const onRefresh = createRefreshCooldown(underlying, COOLDOWN_MS);

		await expect(onRefresh()).resolves.toBe("transient");
		expect(underlying).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(COOLDOWN_MS + 1);
		await expect(onRefresh()).resolves.toBe("ok");
		expect(underlying).toHaveBeenCalledTimes(2);
	});

	it("does not throttle after an expired-session failure (session is dead, not unreachable)", async () => {
		const underlying = refreshMock(["expired", "ok"]);
		const onRefresh = createRefreshCooldown(underlying);

		await expect(onRefresh()).resolves.toBe("expired");
		// No cooldown is armed for `expired` — the next 401 is a fresh attempt.
		await expect(onRefresh()).resolves.toBe("ok");
		expect(underlying).toHaveBeenCalledTimes(2);
	});

	it("resets the failure timestamp after a success", async () => {
		const underlying = refreshMock(["transient", "ok", "transient"]);
		const onRefresh = createRefreshCooldown(underlying, COOLDOWN_MS);

		await expect(onRefresh()).resolves.toBe("transient");
		await vi.advanceTimersByTimeAsync(COOLDOWN_MS + 1);
		await expect(onRefresh()).resolves.toBe("ok");
		// Success resets the window: a new transient failure arms a fresh cooldown.
		await expect(onRefresh()).resolves.toBe("transient");
		expect(underlying).toHaveBeenCalledTimes(3);
	});
});

describe("RefreshResultSchema", () => {
	it("accepts the three verdicts and nothing else", () => {
		expect(RefreshResultSchema.options).toEqual(["ok", "expired", "transient"]);
		expect(RefreshResultSchema.safeParse("maybe").success).toBe(false);
	});
});

describe("createSingleFlightRefresh", () => {
	it("runs one refresh for concurrent callers and hands every caller its result", async () => {
		let finish: (result: RefreshResult) => void = () => undefined;
		const underlying = vi.fn<RefreshCall>(
			() =>
				new Promise<RefreshResult>((resolve) => {
					finish = resolve;
				}),
		);
		const refresh = createSingleFlightRefresh(underlying);

		const callers = Promise.all([refresh(), refresh(), refresh()]);
		finish("ok");

		await expect(callers).resolves.toEqual(["ok", "ok", "ok"]);
		expect(underlying).toHaveBeenCalledTimes(1);
	});

	it("starts a new refresh once the previous one settled, even after a rejection", async () => {
		const underlying = vi.fn<RefreshCall>().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce("expired");
		const refresh = createSingleFlightRefresh(underlying);

		await expect(refresh()).rejects.toThrow("boom");
		await expect(refresh()).resolves.toBe("expired");
		expect(underlying).toHaveBeenCalledTimes(2);
	});
});
