// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import {
	drawnResizeWidths,
	findTouchClientX,
	firstTouch,
	getTableEngineResizeEventClientX,
	type TableEngineTouchListLike,
	type TableEngineTouchPoint,
} from "../table-engine-table-resize";

/** Three columns drawn wider than their own sizes, as when they share a wide container's spare width. */
const DRAWN: ReadonlyMap<string, number> = new Map([
	["name", 200],
	["email", 300],
	["role", 100],
]);
const SIZES: ReadonlyMap<string, number> = new Map([
	["name", 150],
	["email", 200],
	["role", 50],
]);

function sum(widths: ReadonlyMap<string, number>): number {
	return [...widths.values()].reduce((total, width) => total + width, 0);
}

describe("drawnResizeWidths", () => {
	it("moves the dragged edge with the pointer and keeps the table as wide, the columns after it taking up the room", () => {
		const shrink = -60;
		const widths = drawnResizeWidths({ drawn: DRAWN, sizes: SIZES, dragged: ["name"], absorbers: ["email", "role"], delta: shrink });

		expect(widths.get("name")).toBe(200 + shrink);
		// 60 shared 300 : 100 between the two columns after the edge.
		expect(widths.get("email")).toBe(300 + 45);
		expect(widths.get("role")).toBe(100 + 15);
		expect(sum(widths)).toBe(sum(DRAWN));
	});

	it("takes room back from the columns after the edge only down to their own sizes, then lets the table grow", () => {
		const grow = 250;
		const widths = drawnResizeWidths({ drawn: DRAWN, sizes: SIZES, dragged: ["name"], absorbers: ["email", "role"], delta: grow });

		expect(widths.get("name")).toBe(200 + grow);
		// Only 150 of slack (100 + 50): both fall back to their own sizes, and the table is 100 wider.
		expect(widths.get("email")).toBe(200);
		expect(widths.get("role")).toBe(50);
		expect(sum(widths)).toBe(sum(DRAWN) + 100);
	});

	it("never draws the dragged column below nothing, and leaves the columns before it alone", () => {
		const widths = drawnResizeWidths({ drawn: DRAWN, sizes: SIZES, dragged: ["email"], absorbers: ["role"], delta: -1000 });

		expect(widths.get("email")).toBe(0);
		expect(widths.get("name")).toBe(200);
		expect(widths.get("role")).toBe(100 + 300);
	});

	it("splits a group drawn at nothing evenly, and treats unknown columns as nothing", () => {
		const widths = drawnResizeWidths({ drawn: new Map(), sizes: new Map(), dragged: ["a", "b"], absorbers: ["c"], delta: 40 });
		expect(widths.get("a")).toBe(20);
		expect(widths.get("b")).toBe(20);
		// No slack behind the edge: the column after it keeps nothing it never had.
		expect(widths.has("c")).toBe(false);

		const shrunk = drawnResizeWidths({ drawn: new Map([["a", 100]]), sizes: new Map(), dragged: ["a"], absorbers: ["ghost"], delta: -40 });
		expect(shrunk.get("a")).toBe(60);
		expect(shrunk.has("ghost")).toBe(false);
	});

	it("leaves every width alone for no movement", () => {
		expect(drawnResizeWidths({ drawn: DRAWN, sizes: SIZES, dragged: ["name"], absorbers: ["email"], delta: 0 })).toEqual(new Map(DRAWN));
	});
});

/** A touch list over plain points, as the DOM's `TouchList` reads. */
function touchList(points: readonly TableEngineTouchPoint[]): TableEngineTouchListLike {
	return {
		length: points.length,
		item: (index: number): TableEngineTouchPoint | null => points.at(index) ?? null,
	};
}

describe("touch helpers", () => {
	it("finds a touch by its identifier, and the first touch of a list", () => {
		const list = touchList([
			{ identifier: 4, clientX: 10 },
			{ identifier: 7, clientX: 70 },
		]);
		expect(findTouchClientX(list, 7)).toBe(70);
		expect(findTouchClientX(list, 9)).toBeUndefined();
		expect(firstTouch(list)).toEqual({ identifier: 4, clientX: 10 });
		expect(firstTouch(touchList([]))).toBeUndefined();
		// A list that claims a touch it cannot hand back.
		expect(firstTouch({ length: 1, item: (): TableEngineTouchPoint | null => null })).toBeUndefined();
		expect(findTouchClientX({ length: 1, item: (): TableEngineTouchPoint | null => null }, 4)).toBeUndefined();
	});
});

describe("getTableEngineResizeEventClientX", () => {
	it("reads a mouse event's x, and a touch event's from its touches then its changed touches", () => {
		expect(getTableEngineResizeEventClientX(new MouseEvent("mousemove", { clientX: 33 }))).toBe(33);

		const moving = new TouchEvent("touchmove");
		Object.defineProperty(moving, "touches", { value: touchList([{ identifier: 1, clientX: 12 }]) });
		Object.defineProperty(moving, "changedTouches", { value: touchList([]) });
		expect(getTableEngineResizeEventClientX(moving)).toBe(12);
		expect(getTableEngineResizeEventClientX(moving, 1)).toBe(12);

		const ended = new TouchEvent("touchend");
		Object.defineProperty(ended, "touches", { value: touchList([]) });
		Object.defineProperty(ended, "changedTouches", { value: touchList([{ identifier: 1, clientX: 50 }]) });
		expect(getTableEngineResizeEventClientX(ended)).toBe(50);
		expect(getTableEngineResizeEventClientX(ended, 1)).toBe(50);
		expect(getTableEngineResizeEventClientX(ended, 2)).toBeUndefined();

		const empty = new TouchEvent("touchend");
		Object.defineProperty(empty, "touches", { value: touchList([]) });
		Object.defineProperty(empty, "changedTouches", { value: touchList([]) });
		expect(getTableEngineResizeEventClientX(empty)).toBeUndefined();
	});
});
