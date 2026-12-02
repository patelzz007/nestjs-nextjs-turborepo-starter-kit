// @vitest-environment jsdom
// The console's small shared hooks: a ticking clock, and a dialog handler that closes only on close.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCloseOnDismiss, useNow } from "../use-ops-hooks";

const START = 1_790_812_800_000;

beforeEach((): void => {
	vi.useFakeTimers({ now: START });
});

afterEach((): void => {
	vi.useRealTimers();
});

describe("useNow", () => {
	it("ticks every interval, and stops ticking once unmounted", () => {
		const { result, unmount } = renderHook(() => useNow(1_000));
		expect(result.current).toBe(START);

		act((): void => {
			vi.advanceTimersByTime(1_000);
		});
		expect(result.current).toBe(START + 1_000);

		unmount();
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("useCloseOnDismiss", () => {
	it("closes when the dialog reports it closed, not when it opens", () => {
		const onClose = vi.fn();
		const { result } = renderHook(() => useCloseOnDismiss(onClose));

		result.current(true);
		expect(onClose).not.toHaveBeenCalled();

		result.current(false);
		expect(onClose).toHaveBeenCalledTimes(1);
	});
});
