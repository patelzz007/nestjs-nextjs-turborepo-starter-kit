// @vitest-environment jsdom
// The gesture engine's DOM helpers on their own: pixel snapping on a screen that reports no pixel ratio, an axis with
// no usable snap, a surface with nothing to measure, the row nearest a point, pointer capture that throws something
// other than a DOMException, overlays with no gantt root to copy type from, the live region of a gantt that has none,
// and a keyboard step on an event that sits in no row.
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	adoptRootTypography,
	announceInGantt,
	capturePointer,
	closestOrSelf,
	collectSurface,
	commitKeyboardGesture,
	FALLBACK_SNAP_MIN,
	queryWithin,
	readAxisGeometry,
	releaseCapture,
	rowAt,
	snapToPixel,
	type MeasuredRow,
} from "../gantt-dnd";
import { resolveKeyboardIntent } from "../gantt-gesture-math";
import { createGanttStore } from "../gantt-store";
import type { GanttClock, GanttEvent } from "../gantt-types";
import { withPaneViewport } from "../gantt-view-shared";

const UTC = "UTC";
const DAY_START = new Date(Date.UTC(2026, 2, 9));
const DAY_END = new Date(Date.UTC(2026, 2, 10));
const CLOCK: GanttClock = {
	nowEpochMs(): number {
		return DAY_START.getTime();
	},
};

afterEach((): void => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});

describe("snapToPixel", (): void => {
	it("snaps to the device pixel grid, and to whole pixels where the screen reports no ratio", (): void => {
		vi.stubGlobal("devicePixelRatio", 2);
		expect(snapToPixel(1.3)).toBe(1.5);
		vi.stubGlobal("devicePixelRatio", 0);
		expect(snapToPixel(1.3)).toBe(1);
	});
});

describe("readAxisGeometry", (): void => {
	it("falls back to the default snap for a missing or non-positive one", (): void => {
		const axis = document.createElement("div");
		expect(readAxisGeometry(axis).snapMin).toBe(FALLBACK_SNAP_MIN);
		axis.dataset.ganttSnap = "0";
		expect(readAxisGeometry(axis).snapMin).toBe(FALLBACK_SNAP_MIN);
		axis.dataset.ganttSnap = "30";
		expect(readAxisGeometry(axis).snapMin).toBe(30);
	});
});

describe("queryWithin / closestOrSelf", (): void => {
	it("finds inside a root, and nothing without one", (): void => {
		const root = document.createElement("div");
		root.innerHTML = '<span data-slot="inner"></span>';
		expect(queryWithin(root, "[data-slot=inner]")?.tagName).toBe("SPAN");
		expect(queryWithin(root, "[data-slot=missing]")).toBeNull();
		expect(queryWithin(null, "[data-slot=inner]")).toBeNull();
	});

	it("takes the nearest matching ancestor, or the element itself", (): void => {
		const bar = document.createElement("div");
		bar.dataset.slot = "gantt-bar";
		const handle = document.createElement("span");
		bar.append(handle);
		expect(closestOrSelf(handle, "[data-slot=gantt-bar]")).toBe(bar);
		const loose = document.createElement("span");
		expect(closestOrSelf(loose, "[data-slot=gantt-bar]")).toBe(loose);
	});
});

describe("collectSurface", (): void => {
	it("measures nothing without a view, or a view without an axis", (): void => {
		expect(collectSurface(null)).toBeNull();
		expect(collectSurface(document.createElement("div"))).toBeNull();
	});

	it("measures the droppable rows, with an empty id for a row that names no resource", (): void => {
		const root = document.createElement("div");
		root.innerHTML =
			'<div data-gantt-axis=""></div><div data-gantt-row="" data-gantt-resource="r"></div><div data-gantt-row=""></div><div data-gantt-row="" data-gantt-row-static=""></div>';

		expect(collectSurface(root)?.rows.map((row: MeasuredRow): string => row.resourceId)).toEqual(["r", ""]);
	});
});

describe("rowAt", (): void => {
	const ROWS: readonly MeasuredRow[] = [
		{ resourceId: "a", top: 0, bottom: 40 },
		{ resourceId: "b", top: 40, bottom: 80 },
	];

	it("finds the row under a point, else the nearest, and none among no rows", (): void => {
		expect(rowAt(ROWS, 50)?.resourceId).toBe("b");
		expect(rowAt(ROWS, -100)?.resourceId).toBe("a");
		expect(rowAt(ROWS, 500)?.resourceId).toBe("b");
		expect(rowAt([], 10)).toBeUndefined();
	});
});

describe("pointer capture", (): void => {
	it("rethrows anything but the DOMException a lost pointer raises", (): void => {
		const origin = document.createElement("div");
		origin.setPointerCapture = (): void => {
			throw new TypeError("broken");
		};
		origin.hasPointerCapture = (): boolean => {
			throw new TypeError("broken");
		};

		expect((): void => {
			capturePointer(origin, 1);
		}).toThrow(TypeError);
		expect((): void => {
			releaseCapture(origin, 1);
		}).toThrow(TypeError);
	});
});

describe("adoptRootTypography / announceInGantt / withPaneViewport", (): void => {
	it("copies no type without a gantt root", (): void => {
		const overlay = document.createElement("div");
		adoptRootTypography(overlay, null);
		expect(overlay.getAttribute("style")).toBeNull();
	});

	it("announces into the gantt's live region, and says nothing without one", (): void => {
		const root = document.createElement("div");
		root.dataset.slot = "gantt";
		root.innerHTML = '<div data-slot="gantt-announcer"></div><span></span>';
		const origin = root.querySelector("span");

		announceInGantt(origin, "Moved");
		expect(root.querySelector("[data-slot=gantt-announcer]")?.textContent).toBe("Moved");

		announceInGantt(null, "Lost");
		announceInGantt(document.createElement("span"), "Lost");
		expect(root.querySelector("[data-slot=gantt-announcer]")?.textContent).toBe("Moved");
	});

	it("runs only with a pane that draws a scroll viewport", (): void => {
		const action = vi.fn<(viewport: HTMLElement) => void>();
		withPaneViewport(null, action);
		withPaneViewport(document.createElement("div"), action);
		expect(action).not.toHaveBeenCalled();

		const pane = document.createElement("div");
		pane.innerHTML = '<div data-slot="scroll-area-viewport"></div>';
		withPaneViewport(pane, action);
		expect(action).toHaveBeenCalledOnce();
	});
});

describe("commitKeyboardGesture", (): void => {
	it("steps an event that sits in no row against no neighbours", (): void => {
		const unassigned: GanttEvent = { id: "u", title: "Unassigned", start: DAY_START, end: DAY_END };
		const { instance } = createGanttStore({
			labels: UI_KIT_LABELS_EN.gantt,
			timeZone: UTC,
			clock: CLOCK,
			defaultScale: "week",
			defaultDate: DAY_START,
			defaultEvents: [unassigned],
			overlap: "reject",
		});
		const [occurrence] = instance.api.getOccurrences();
		const intent = resolveKeyboardIntent({ key: "ArrowRight", shiftKey: false, altKey: false, isRtl: false });
		if (occurrence === undefined || intent === null) {
			throw new Error("fixture missing");
		}

		expect(commitKeyboardGesture({ instance, occurrence, intent })).toBe(true);
	});
});
