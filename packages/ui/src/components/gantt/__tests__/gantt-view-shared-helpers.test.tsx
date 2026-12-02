// @vitest-environment jsdom
// The gantt view's small shared helpers: line strokes, the scroll start written mirrored right to left, a pointer's
// place on a track (mirrored, and zero on a track with no width), wheel units for pixel, line and page deltas, the
// root font size with its fallback, the server's empty today key, draft layouts compared by value, and an id list
// that is controlled or keeps its own state.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	DASHED_LINE_CLASS,
	DOM_DELTA_LINE,
	DOM_DELTA_PAGE,
	FALLBACK_REM_PX,
	isSameDraftLayout,
	readRemPx,
	readServerTodayKey,
	setScrollStart,
	strokeClass,
	trackPoint,
	useIdList,
	WHEEL_LINE_PX,
	wheelUnitPx,
} from "../gantt-view-shared";

type Direction = "ltr" | "rtl";

function inDirection(direction: Direction): CSSStyleDeclaration {
	const style = document.createElement("div").style;
	style.direction = direction;
	style.fontSize = "not-a-size";
	return style;
}

function rightToLeft(): CSSStyleDeclaration {
	return inDirection("rtl");
}

function leftToRight(): CSSStyleDeclaration {
	return inDirection("ltr");
}

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("gantt view shared helpers", () => {
	it("draws dashed or solid lines", () => {
		expect(strokeClass("dashed")).toBe(DASHED_LINE_CLASS);
		expect(strokeClass(null)).toBe("bg-border");
	});

	it("writes the scroll start mirrored right to left", () => {
		const viewport = document.createElement("div");
		vi.spyOn(window, "getComputedStyle").mockImplementation(rightToLeft);
		setScrollStart(viewport, 120);
		expect(viewport.scrollLeft).toBe(-120);
	});

	it("places a pointer on a track, mirrored right to left, and at zero on a track with no width", () => {
		const track = document.createElement("div");
		vi.spyOn(track, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 0, 200, 20));

		vi.spyOn(window, "getComputedStyle").mockImplementation(rightToLeft);
		expect(trackPoint(track, 150.4)).toEqual({ fraction: (300 - 150.4) / 200, offset: 150 });

		vi.spyOn(window, "getComputedStyle").mockImplementation(leftToRight);
		vi.spyOn(track, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 0, 0, 20));
		expect(trackPoint(track, 150).fraction).toBe(0);
	});

	it("turns wheel deltas into pixels for each delta mode", () => {
		expect(wheelUnitPx(new WheelEvent("wheel", { deltaMode: DOM_DELTA_LINE }), 600)).toBe(WHEEL_LINE_PX);
		expect(wheelUnitPx(new WheelEvent("wheel", { deltaMode: DOM_DELTA_PAGE }), 600)).toBe(600);
		expect(wheelUnitPx(new WheelEvent("wheel", { deltaMode: 0 }), 600)).toBe(1);
	});

	it("falls back to the default rem when the root font size is unreadable, and has no server today key", () => {
		vi.spyOn(window, "getComputedStyle").mockImplementation(leftToRight);
		expect(readRemPx()).toBe(FALLBACK_REM_PX);
		expect(readServerTodayKey()).toBeNull();
	});

	it("compares draft layouts by value", () => {
		const draft = { resourceId: "r", startMs: 1, endMs: 2 };
		expect(isSameDraftLayout(draft, draft)).toBe(true);
		expect(isSameDraftLayout(draft, { ...draft })).toBe(true);
		expect(isSameDraftLayout(draft, null)).toBe(false);
		expect(isSameDraftLayout(null, draft)).toBe(false);
		expect(isSameDraftLayout(draft, { ...draft, resourceId: "s" })).toBe(false);
		expect(isSameDraftLayout(draft, { ...draft, startMs: 0 })).toBe(false);
		expect(isSameDraftLayout(draft, { ...draft, endMs: 3 })).toBe(false);
	});

	it("keeps its own id list, or follows a controlled one while reporting changes", () => {
		const onChange = vi.fn<(ids: readonly string[]) => void>();
		const own = renderHook(() => useIdList(undefined, undefined, undefined));
		const [ownIds, setOwnIds] = own.result.current;
		expect(ownIds).toEqual([]);
		act((): void => {
			setOwnIds(["a"]);
		});
		const [ownAfter] = own.result.current;
		expect(ownAfter).toEqual(["a"]);

		const controlled = renderHook(() => useIdList(["x"], ["y"], onChange));
		const [, setControlledIds] = controlled.result.current;
		act((): void => {
			setControlledIds(["z"]);
		});
		const [controlledAfter] = controlled.result.current;
		expect(controlledAfter).toEqual(["x"]);
		expect(onChange).toHaveBeenCalledWith(["z"]);
	});
});
