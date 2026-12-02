// @vitest-environment jsdom
// Edge chips for bars scrolled out of view: a row whose bar ends before the visible start gets a start chip, one
// whose bar begins past the visible end gets an end chip (nudging the zoom control inward when it shares its band),
// and rows without a bar, under the header or past the bottom get none. The chip and drag-link comparers see through
// equal copies.
import { afterEach, describe, expect, it, vi } from "vitest";

import { isSameChipList, isSameDragLink, measureOffscreenChips } from "../gantt-view-chrome";

const PANE_HEIGHT = 400;
const AXIS_WIDTH = 1000;
const VIEWPORT_WIDTH = 300;
const ROW_HEIGHT = 40;

afterEach((): void => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

interface RowSpec {
	readonly id: string;
	readonly top: number;
	readonly from?: string;
	readonly to?: string;
	readonly startMs?: string;
}

/** A pane with a header, a zoom control, an axis and the given rows, laid out by `top`. */
function buildPane(rows: readonly RowSpec[], withZoom: boolean): { readonly pane: HTMLElement; readonly viewport: HTMLElement; readonly zoom: HTMLElement | null } {
	const pane = document.createElement("div");
	const viewport = document.createElement("div");
	const header = document.createElement("div");
	header.dataset.slot = "gantt-timeline-header";
	const axis = document.createElement("div");
	axis.dataset.ganttAxis = "";
	Object.defineProperty(axis, "offsetWidth", { configurable: true, value: AXIS_WIDTH });
	Object.defineProperty(viewport, "clientWidth", { configurable: true, value: VIEWPORT_WIDTH });
	viewport.scrollLeft = 300;
	viewport.append(header, axis);
	const rects = new Map<Element, DOMRect>([
		[pane, new DOMRect(0, 0, VIEWPORT_WIDTH, PANE_HEIGHT)],
		[header, new DOMRect(0, 0, VIEWPORT_WIDTH, 30)],
	]);
	for (const spec of rows) {
		const row = document.createElement("div");
		row.dataset.ganttRow = "";
		row.dataset.ganttRowId = spec.id;
		if (spec.from !== undefined) {
			row.dataset.ganttBarMin = spec.from;
		}
		if (spec.to !== undefined) {
			row.dataset.ganttBarMax = spec.to;
		}
		if (spec.startMs !== undefined) {
			row.dataset.ganttBarStartMs = spec.startMs;
		}
		row.dataset.ganttBarLabel = spec.id;
		rects.set(row, new DOMRect(0, spec.top, VIEWPORT_WIDTH, ROW_HEIGHT));
		viewport.append(row);
	}
	let zoom: HTMLElement | null = null;
	if (withZoom) {
		zoom = document.createElement("div");
		zoom.dataset.slot = "gantt-zoom";
		rects.set(zoom, new DOMRect(0, 300, 40, 40));
		pane.append(zoom);
	}
	pane.append(viewport);
	document.body.append(pane);
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rectOf(this: Element): DOMRect {
		return rects.get(this) ?? new DOMRect();
	});
	return { pane, viewport, zoom };
}

describe("measureOffscreenChips", () => {
	it("puts a start chip before the view and an end chip past it, and shifts the zoom control out of an end chip's band", () => {
		const { pane, viewport, zoom } = buildPane(
			[
				{ id: "before", top: 100, from: "0.05", to: "0.1", startMs: "1000" },
				{ id: "after", top: 300, from: "0.8", to: "0.9" },
				{ id: "inside", top: 150, from: "0.35", to: "0.5" },
				{ id: "no-bar", top: 200 },
				{ id: "under-header", top: 0, from: "0.05", to: "0.1" },
				{ id: "past-bottom", top: PANE_HEIGHT, from: "0.05", to: "0.1" },
			],
			true,
		);

		const chips = measureOffscreenChips(pane, viewport);

		expect(chips.map((chip) => [chip.id, chip.side, chip.startMs])).toEqual([
			["before", "start", 1000],
			["after", "end", null],
		]);
		expect(zoom?.style.getPropertyValue("--gantt-zoom-shift")).not.toBe("0px");
	});

	it("works without a header or a zoom control", () => {
		const { pane, viewport } = buildPane([{ id: "after", top: 100, from: "0.8", to: "0.9" }], false);
		viewport.querySelector("[data-slot=gantt-timeline-header]")?.remove();

		expect(measureOffscreenChips(pane, viewport).map((chip) => chip.side)).toEqual(["end"]);
	});
});

describe("isSameChipList and isSameDragLink", () => {
	type Chip = Parameters<typeof isSameChipList>[0][number];
	const CHIP: Chip = { id: "a", side: "start", top: 10, target: 5, label: "A", color: undefined, startMs: null };

	it("compares chip lists by each chip's id, side, place and target", () => {
		expect(isSameChipList([CHIP], [{ ...CHIP }])).toBe(true);
		expect(isSameChipList([CHIP], [{ ...CHIP, top: 11 }])).toBe(false);
		expect(isSameChipList([CHIP], [])).toBe(false);
	});

	it("compares drag links by event and span, null included", () => {
		const link = { eventId: "e", startMs: 1, endMs: 2 };
		expect(isSameDragLink(null, null)).toBe(true);
		expect(isSameDragLink(link, { ...link })).toBe(true);
		expect(isSameDragLink(link, null)).toBe(false);
		expect(isSameDragLink(link, { ...link, endMs: 3 })).toBe(false);
	});
});
