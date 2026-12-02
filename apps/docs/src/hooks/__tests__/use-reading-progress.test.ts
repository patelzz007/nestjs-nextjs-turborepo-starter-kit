// @vitest-environment jsdom
// The reading-progress hook before its article mounts (nothing to measure, so it stays empty), and a burst of scroll
// events, which asks for one measurement per frame, not one per event.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EMPTY_READING_STATE, useReadingProgress } from "../use-reading-progress";

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("useReadingProgress", () => {
	it("stays empty without an article, and measures once per frame however often the page scrolls", () => {
		const frame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
		const { result } = renderHook(() => useReadingProgress({ current: null }, [], []));

		act((): void => {
			window.dispatchEvent(new Event("scroll"));
			window.dispatchEvent(new Event("scroll"));
		});

		expect(result.current).toEqual({ group: EMPTY_READING_STATE, item: EMPTY_READING_STATE });
		expect(frame).toHaveBeenCalledTimes(1);
	});
});
