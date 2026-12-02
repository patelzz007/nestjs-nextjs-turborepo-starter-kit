// @vitest-environment jsdom
// The shipment timeline's focus follower: the browser's own scroll of the clipped row is undone, and a stage that
// focus lands on is brought in through the carousel only when it sits past either edge of the row.
import { afterEach, describe, expect, it, vi } from "vitest";

import { followFocus, type FocusFollowingApi } from "@/components/component-showcase/examples/stepper/stepper-18";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

const ROW = DOMRect.fromRect({ x: 0, y: 0, width: 300, height: 40 });
const INSIDE_ROW = DOMRect.fromRect({ x: 50, y: 0, width: 200, height: 40 });
const PAST_RIGHT_EDGE = DOMRect.fromRect({ x: 250, y: 0, width: 200, height: 40 });
const PAST_LEFT_EDGE = DOMRect.fromRect({ x: -150, y: 0, width: 200, height: 40 });

interface Row {
	readonly api: FocusFollowingApi;
	readonly root: HTMLElement;
	readonly slides: readonly HTMLElement[];
	readonly scrolledTo: number[];
}

/** A row of `count` stages, each holding a focusable button, with two scroll snaps. */
function buildRow(count: number): Row {
	const root = document.createElement("div");
	vi.spyOn(root, "getBoundingClientRect").mockReturnValue(ROW);
	const slides = Array.from({ length: count }, (): HTMLElement => {
		const slide = document.createElement("div");
		slide.dataset.slot = "carousel-item";
		slide.append(document.createElement("button"));
		root.append(slide);
		return slide;
	});
	document.body.append(root);
	const scrolledTo: number[] = [];
	const api: FocusFollowingApi = {
		rootNode: (): HTMLElement => root,
		slideNodes: (): HTMLElement[] => [...slides],
		scrollSnapList: (): number[] => [0, 1],
		scrollTo: (index: number): void => {
			scrolledTo.push(index);
		},
	};
	return { api, root, slides, scrolledTo };
}

function focusOn(target: EventTarget): FocusEvent {
	const event = new FocusEvent("focus");
	Object.defineProperty(event, "target", { value: target });
	return event;
}

function buttonIn(slide: HTMLElement | undefined): HTMLElement {
	const button = slide?.querySelector("button");
	if (button === null || button === undefined) {
		throw new Error("every stage holds a button");
	}
	return button;
}

afterEach((): void => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

describe("followFocus", () => {
	installJsdomUiShims();

	it("undoes the browser's scroll and leaves focus outside any stage alone", () => {
		const { api, root, scrolledTo } = buildRow(2);
		root.scrollLeft = 80;

		expect(followFocus(api, focusOn(root))).toBe(false);
		expect(followFocus(api, focusOn(window))).toBe(false);

		expect(root.scrollLeft).toBe(0);
		expect(scrolledTo).toEqual([]);
	});

	it("ignores a stage the carousel does not track", () => {
		const { api, scrolledTo } = buildRow(2);
		const stray = document.createElement("div");
		stray.dataset.slot = "carousel-item";
		const strayButton = document.createElement("button");
		stray.append(strayButton);
		document.body.append(stray);

		expect(followFocus(api, focusOn(strayButton))).toBe(false);
		expect(scrolledTo).toEqual([]);
	});

	it("leaves a stage that is already in view where it is", () => {
		const { api, slides, scrolledTo } = buildRow(2);
		const [first] = slides;
		vi.spyOn(buttonIn(first).parentElement ?? document.body, "getBoundingClientRect").mockReturnValue(INSIDE_ROW);

		followFocus(api, focusOn(buttonIn(first)));

		expect(scrolledTo).toEqual([]);
	});

	it("brings a stage past either edge in, capped at the last snap", () => {
		const { api, slides, scrolledTo } = buildRow(3);
		const [first, , third] = slides;
		vi.spyOn(third ?? document.body, "getBoundingClientRect").mockReturnValue(PAST_RIGHT_EDGE);
		vi.spyOn(first ?? document.body, "getBoundingClientRect").mockReturnValue(PAST_LEFT_EDGE);

		followFocus(api, focusOn(buttonIn(third)));
		followFocus(api, focusOn(buttonIn(first)));

		expect(scrolledTo).toEqual([1, 0]);
	});
});
