// The showcase's sweep: every example of every component rendered, then used control by control the way a reader
// would: typing into each field and pressing each button, checkbox, switch, radio, tab, menu item and option, in
// the popups they open too. Each example must keep drawing throughout, and nothing may log a React error.
//
// It is split across files (components/component-showcase/__tests__/showcase-sweep-<n>.test.tsx), each taking every
// SHOWCASE_SWEEP_SHARDS-th example: Vitest runs one file in one worker, and the 1,700 examples in one file would
// set the whole suite's wall time. The mobile app sweeps its showcase the same way (apps/mobile/test/showcase-sweep.tsx).

import { format } from "node:util";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_FEATURE_EXAMPLES, ALL_GUIDELINE_EXAMPLES } from "@/components/component-showcase/generated/examples";
import { SHOWCASE_CATALOG_ORDER } from "@/components/component-showcase/showcase-catalog";
import { installJsdomUiShims, installMatchedMediaQueries } from "@/testing/jsdom-ui-shims";

/** How many files the sweep is split across (one `showcase-sweep-<n>.test.tsx` per shard, n = 1…this). */
export const SHOWCASE_SWEEP_SHARDS = 6;

/** One example to sweep: its component, a name for the test, and what it renders. */
export interface SweptExample {
	readonly slug: string;
	readonly name: string;
	readonly component: React.ComponentType;
}

/** Every feature example and every Do / Don't side, in catalog order. */
export const SWEPT_EXAMPLES: readonly SweptExample[] = SHOWCASE_CATALOG_ORDER.flatMap(({ entry }): SweptExample[] => [
	...(ALL_FEATURE_EXAMPLES.get(entry.slug) ?? []).map((example): SweptExample => ({ slug: entry.slug, name: example.label, component: example.component })),
	...(ALL_GUIDELINE_EXAMPLES.get(entry.slug) ?? []).map((example): SweptExample => ({ slug: entry.slug, name: example.file, component: example.component })),
]);

/**
 * The items of shard `shard` (0-based) of `shards`: every `shards`-th item, starting at `shard`, so the heavy
 * components (the data grid, the calendar, the gantt) spread across the shards.
 */
export function itemsOfShard<Item>(items: readonly Item[], shard: number, shards: number): Item[] {
	if (!Number.isInteger(shards) || shards < 1) {
		throw new RangeError(`A split needs at least one shard, not ${String(shards)}`);
	}
	if (!Number.isInteger(shard) || shard < 0 || shard >= shards) {
		throw new RangeError(`Shard ${String(shard)} is outside 0…${String(shards - 1)}`);
	}
	return items.filter((_item: Item, position: number): boolean => position % shards === shard);
}

/** The roles a reader presses. Links are left out: jsdom cannot navigate. */
const PRESSABLE_ROLES: readonly string[] = ["button", "checkbox", "switch", "radio", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "combobox", "treeitem"];

/**
 * How many controls one example gets: enough to open its popups, press what they hold and reach the controls at the
 * bottom of a playground's panel, bounded for long lists. Presses run on fake time, so a higher bound costs seconds.
 */
const MAX_PRESSES = 96;

/**
 * What the sweep types into every field, in turn, as a reader trying it out would: nothing, a number, a short word,
 * a longer word with digits, one with digits and a symbol (a strong password), and finally a plain name — the value
 * the field keeps while the controls are pressed.
 */
const TYPED_VALUES: readonly string[] = ["", "42", "Ada12345", "Ada-2026!x", "Ada"];

/**
 * The keys a reader edits a single-line field with once it holds text, in turn: move through suggestions, take one
 * (comma and Tab separate tags), delete back, and confirm with Enter, which a popup's editor commits on.
 */
const FIELD_KEYS: readonly string[] = ["ArrowDown", "ArrowUp", ",", "Tab", "Backspace", "Enter"];

/** Input types that take no typing: they are pressed (checkbox, radio), picked from a dialog (file, colour) or not shown. */
const UNTYPED_INPUT_TYPES: ReadonlySet<string> = new Set(["checkbox", "radio", "hidden", "file", "color", "range", "button", "submit", "reset", "image"]);

/** A sweep of a heavy example (a grid, a calendar), every press measured by the coverage instrumenter, takes a while. */
const SWEEP_TIMEOUT_MS = 60_000;

/** Every enabled control a reader can press, in document order (popups included: they render into the body). */
function pressables(): HTMLElement[] {
	return PRESSABLE_ROLES.flatMap((role: string): HTMLElement[] => screen.queryAllByRole(role)).filter(
		(element: HTMLElement): boolean => !element.hasAttribute("disabled") && element.getAttribute("aria-disabled") !== "true",
	);
}

/**
 * Presses `target` the way a mouse does. An option gets the pointer press first: Base UI's select and listbox
 * commit only a click that started on the item, so a bare click there picks nothing.
 */
function pressLikeAMouse(target: HTMLElement): void {
	if (target.getAttribute("role") === "option") {
		fireEvent.pointerDown(target, { pointerType: "mouse", button: 0, isPrimary: true });
	}
	fireEvent.click(target);
}

/** Every enabled field a reader can type into — text, password, number, search, email and the rest — in document order. */
function typeableFields(): (HTMLInputElement | HTMLTextAreaElement)[] {
	return [...document.body.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].filter(
		(field): boolean => !field.disabled && !field.readOnly && !(field instanceof HTMLInputElement && UNTYPED_INPUT_TYPES.has(field.type)),
	);
}

/** A file far larger than any upload example accepts: its size is reported, not allocated. */
const OVERSIZED_FILE_BYTES = 512 * 1024 * 1024;

/** What a reader picks for a file field: a small image, a document, and one file far too large. */
function pickedFiles(): File[] {
	const oversized = new File(["0"], "archive.zip", { type: "application/zip" });
	Object.defineProperty(oversized, "size", { value: OVERSIZED_FILE_BYTES });
	return [new File(["\u0089PNG"], "photo.png", { type: "image/png" }), new File(["%PDF-1.7"], "brief.pdf", { type: "application/pdf" }), oversized];
}

/**
 * Picks files into each file field not used yet (the change a file dialog makes) and drops them on the field's drop
 * zone (the nearest element that takes a drop), as a reader does both ways.
 */
function pickIntoNewFileFields(typed: WeakSet<Element>): void {
	for (const field of document.body.querySelectorAll<HTMLInputElement>("input[type=file]")) {
		if (typed.has(field) || field.disabled || !field.isConnected) {
			continue;
		}
		typed.add(field);
		fireEvent.change(field, { target: { files: pickedFiles() } });
		const zone = field.parentElement;
		if (zone !== null) {
			const dataTransfer = { files: pickedFiles(), items: [], types: ["Files"] };
			fireEvent.dragEnter(zone, { dataTransfer });
			fireEvent.dragOver(zone, { dataTransfer });
			fireEvent.dragLeave(zone, { dataTransfer });
			fireEvent.drop(zone, { dataTransfer });
		}
	}
}

/**
 * Focuses each field not typed into yet, types each of TYPED_VALUES into it, edits a single-line field with each of
 * FIELD_KEYS (ending on Enter, which a popup's editor commits on) and leaves it; then picks files into each new file
 * field.
 */
function typeIntoNewFields(typed: WeakSet<Element>): void {
	pickIntoNewFileFields(typed);
	for (const field of typeableFields()) {
		if (typed.has(field) || !field.isConnected) {
			continue;
		}
		typed.add(field);
		fireEvent.focus(field);
		for (const value of TYPED_VALUES) {
			fireEvent.change(field, { target: { value } });
		}
		if (field instanceof HTMLInputElement) {
			for (const key of FIELD_KEYS) {
				fireEvent.keyDown(field, { key });
			}
		}
		fireEvent.blur(field);
	}
}

/** How long a reader watches an example before using it: long enough for its demo timers (a simulated check, an upload, a toast) to run out. */
const WATCH_MS = 10_000;
/** How long a reader waits after each press, for what the press started (a copy's check mark, a simulated save). */
const AFTER_PRESS_MS = 2_000;

/**
 * How much time passes between renders. A demo's next tick is scheduled by the effect of its last render, so time
 * passes in steps, each settled inside `act`: one long jump would run only the timers already set.
 */
const TICK_MS = 1_000;

/** Lets `ms` of (fake) time pass a tick at a time, settling the timers and promises each runs inside `act`, as React expects. */
async function passTime(ms: number): Promise<void> {
	for (let elapsed = 0; elapsed < ms; elapsed += TICK_MS) {
		await act(async (): Promise<void> => {
			await vi.advanceTimersByTimeAsync(TICK_MS);
		});
	}
}

/**
 * Watches the example run, types into every field and presses up to MAX_PRESSES controls, re-reading the controls
 * after each press, typing into any field a press revealed (a popup's editor, a step's form) and waiting for what it
 * started; then walks the first controls with the keyboard and leaves with Escape. Other demo surfaces (the
 * dashboard's showcases) are used the same way. The caller runs on fake timers (`vi.useFakeTimers()`). `maxPresses`
 * bounds the presses: the gallery's 1,700 examples keep the default; a surface swept on its own can take every control.
 */
export async function exerciseEveryControl(maxPresses: number = MAX_PRESSES): Promise<void> {
	await passTime(WATCH_MS);
	// jsdom never loads an image: report each one loaded, so spinners give way to the picture.
	settleEveryImage("load");
	await passTime(AFTER_PRESS_MS);
	const typed = new WeakSet<Element>();
	typeIntoNewFields(typed);
	for (let step = 0; step < maxPresses; step += 1) {
		const target = pressables().at(step);
		if (target === undefined) {
			break;
		}
		// A press focuses the control first, as a pointer or the keyboard does.
		act((): void => {
			target.focus();
		});
		pressLikeAMouse(target);
		typeIntoNewFields(typed);
		await passTime(AFTER_PRESS_MS);
	}
	pressReaderKeys();
	nudgeEverySlider();
	hoverEveryControl();
	scrollEveryScroller();
	dragEveryHandle();
	await passTime(AFTER_PRESS_MS);
	// Then a network that fails: every image reports an error, so fallbacks (initials, placeholders) show.
	settleEveryImage("error");
	await passTime(AFTER_PRESS_MS);
	// A reader leaves with Escape: whatever popup is still open closes the way the keyboard closes it.
	fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
	await passTime(WATCH_MS);
}

/** A slider's keys: up and down by a step and a page, and to either end. */
const SLIDER_KEYS: readonly string[] = ["ArrowRight", "ArrowUp", "PageUp", "End", "ArrowLeft", "ArrowDown", "PageDown", "Home"];

/** Every slider walked with its keys: its thumbs are range inputs, which take no press. */
function nudgeEverySlider(): void {
	for (const thumb of document.body.querySelectorAll<HTMLElement>("[role='slider'], input[type='range']")) {
		act((): void => {
			for (const key of SLIDER_KEYS) {
				fireEvent.keyDown(thumb, { key });
			}
		});
	}
}

/** A mouse resting on, then leaving, the first controls: tooltips, hover cards and hover states open and close. */
function hoverEveryControl(): void {
	for (const target of pressables().slice(0, MAX_KEYBOARD_CONTROLS)) {
		if (!target.isConnected) {
			continue;
		}
		act((): void => {
			fireEvent.pointerEnter(target, { pointerType: "mouse" });
			fireEvent.mouseEnter(target);
			fireEvent.pointerMove(target, { pointerType: "mouse" });
			fireEvent.mouseOver(target);
			fireEvent.pointerLeave(target, { pointerType: "mouse" });
			fireEvent.mouseLeave(target);
		});
	}
}

/** What scrolls on its own: scroll areas, logs and feeds. */
const SCROLLER_SELECTOR = "[data-slot$='viewport'], [data-slot*='scroll'], [role='log'], [role='feed']";
/** Far enough down to leave the top, as a reader reading on does. */
const SCROLL_DOWN_PX = 400;

/** Scrolls every scroller down and back to the top, the way a reader does. */
function scrollEveryScroller(): void {
	for (const scroller of document.body.querySelectorAll<HTMLElement>(SCROLLER_SELECTOR)) {
		act((): void => {
			scroller.scrollTop = SCROLL_DOWN_PX;
			fireEvent.scroll(scroller);
			scroller.scrollTop = 0;
			fireEvent.scroll(scroller);
		});
	}
}

/** Reports every image on the page as loaded, or as failed, the way a browser does once the network answers. */
function settleEveryImage(outcome: "load" | "error"): void {
	for (const image of document.body.querySelectorAll("img")) {
		act((): void => {
			if (outcome === "load") {
				fireEvent.load(image);
			} else {
				fireEvent.error(image);
			}
		});
	}
}

/**
 * What a pointer drags: a drawing surface, a slider's thumb, a sortable or draggable item, a resize or drag handle.
 * Each is dragged once, a short way down and to the right, the way a mouse and a finger drag.
 */
const DRAGGABLE_SELECTOR = "canvas, [role='slider'], [draggable='true'], [data-sortable-item], [data-slot$='handle'], [aria-roledescription='sortable']";

/** How many surfaces one example gets dragged: the first few, bounded for long sortable lists. */
const MAX_DRAGS = 8;

/** The drag's path, in client pixels: pressed here, moved twice, let go. */
const DRAG_PATH: readonly (readonly [x: number, y: number])[] = [
	[10, 10],
	[40, 30],
	[80, 60],
];

function dragEveryHandle(): void {
	const surfaces = [...document.body.querySelectorAll<HTMLElement>(DRAGGABLE_SELECTOR)].slice(0, MAX_DRAGS);
	for (const surface of surfaces) {
		const [start, ...moves] = DRAG_PATH;
		const [startX, startY] = start ?? [0, 0];
		act((): void => {
			fireEvent.pointerDown(surface, { pointerId: 1, button: 0, buttons: 1, clientX: startX, clientY: startY, pointerType: "mouse", isPrimary: true });
			fireEvent.mouseDown(surface, { button: 0, buttons: 1, clientX: startX, clientY: startY });
			for (const [x, y] of moves) {
				fireEvent.pointerMove(surface, { pointerId: 1, buttons: 1, clientX: x, clientY: y, pointerType: "mouse", isPrimary: true });
				fireEvent.mouseMove(surface, { buttons: 1, clientX: x, clientY: y });
			}
			fireEvent.pointerUp(surface, { pointerId: 1, button: 0, clientX: 80, clientY: 60, pointerType: "mouse", isPrimary: true });
			fireEvent.mouseUp(surface, { button: 0, clientX: 80, clientY: 60 });
		});
	}
}

/** The keys a keyboard reader moves and acts with. */
const READER_KEYS: readonly string[] = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End", "PageDown", "PageUp", "F2", "Enter", " "];

/** The keyboard's way to a control's context menu: Shift+F10 (the context menu key's twin). */
const CONTEXT_MENU_KEY: KeyboardEventInit = { key: "F10", shiftKey: true };

/** How many controls the keyboard visits: the first ones, where an example's own key handling lives. */
const MAX_KEYBOARD_CONTROLS = 16;

/**
 * Focuses each of the first controls and presses every reader key on it, as a keyboard reader would, then asks for
 * its context menu from the keyboard and with a right click.
 */
function pressReaderKeys(): void {
	for (let step = 0; step < MAX_KEYBOARD_CONTROLS; step += 1) {
		const target = pressables().at(step);
		if (target === undefined) {
			return;
		}
		act((): void => {
			target.focus();
		});
		for (const key of READER_KEYS) {
			fireEvent.keyDown(target, { key });
			fireEvent.keyUp(target, { key });
		}
		fireEvent.keyDown(target, CONTEXT_MENU_KEY);
		fireEvent.contextMenu(target);
	}
}

/** One argument of a `console.error` call (React passes a format string and its values). */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

/** Registers the sweep of shard `shard` (0-based). */
/**
 * Where an example is swept: on a desktop (no media query matches), or on a device where every one does (a phone,
 * a coarse pointer, reduced motion, a dark scheme), so each example also takes its other branch of each query.
 */
export type ShowcaseSweepMedia = "desktop" | "every-query";

/** The second pass only needs to reach the other branch of each query, not press every control again. */
const EVERY_QUERY_MAX_PRESSES = 24;

export function describeShowcaseSweep(shard: number, media: ShowcaseSweepMedia = "desktop"): void {
	const examples = itemsOfShard(SWEPT_EXAMPLES, shard, SHOWCASE_SWEEP_SHARDS);
	const maxPresses = media === "desktop" ? MAX_PRESSES : EVERY_QUERY_MAX_PRESSES;

	describe(`every showcase example, used (${media})`, () => {
		installJsdomUiShims();
		if (media === "every-query") {
			installMatchedMediaQueries();
		}
		/** What React (or anything else) logged as an error during the current example, formatted as printed. */
		let logged: string[] = [];

		beforeEach((): void => {
			logged = [];
			vi.spyOn(console, "error").mockImplementation((...parts: readonly LoggedPart[]): void => {
				logged.push(format(...parts));
			});
			// The examples' demo timers (simulated checks, uploads, toasts) run on the sweep's clock.
			vi.useFakeTimers();
		});

		afterEach((): void => {
			cleanup();
			vi.useRealTimers();
			vi.restoreAllMocks();
		});

		it.each(examples.map((example): [string, string, SweptExample] => [example.slug, example.name, example]))(
			"%s — %s keeps working through every control",
			async (_slug: string, _name: string, { component: Example }: SweptExample): Promise<void> => {
				const { container } = render(<Example />, { wrapper: UiKitTestProviders });

				await exerciseEveryControl(maxPresses);

				expect(container.childElementCount).toBeGreaterThan(0);
				expect(logged).toEqual([]);
			},
			SWEEP_TIMEOUT_MS,
		);
	});
}
