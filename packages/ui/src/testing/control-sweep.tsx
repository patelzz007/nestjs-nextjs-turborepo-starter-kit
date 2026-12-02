// A composite component used control by control, the way a reader tries it out: every field typed into, every
// control pressed (popups included: they render into the body), the first controls walked with the keyboard and
// asked for their context menu, every drag surface dragged, and Escape to leave. The components' own suites assert
// what each control does; a sweep asserts the component keeps drawing whatever a reader does, and reaches the
// paths a scripted test never thinks to take. The caller runs on fake timers (`vi.useFakeTimers()`).
import { act, fireEvent, screen } from "@testing-library/react";
import { vi } from "vitest";

/** The roles a reader presses. Links are left out: jsdom cannot navigate. */
const PRESSABLE_ROLES: readonly string[] = [
	"button",
	"checkbox",
	"switch",
	"radio",
	"tab",
	"menuitem",
	"menuitemcheckbox",
	"menuitemradio",
	"option",
	"combobox",
	"treeitem",
	"gridcell",
];

/** What a reader types into every field, in turn: nothing, a number, a word, a date-like and a time-like string. */
const TYPED_VALUES: readonly string[] = ["", "42", "Ada", "2026-03-15", "9:30 pm"];

/** The keys a reader moves and acts with on a focused control. */
const READER_KEYS: readonly string[] = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End", "PageDown", "PageUp", "F2", "Enter", " ", "Delete", "Backspace"];

/** Input types that take no typing. */
const UNTYPED_INPUT_TYPES: ReadonlySet<string> = new Set(["checkbox", "radio", "hidden", "file", "color", "range", "button", "submit", "reset", "image"]);

/** What a pointer drags: a drawing surface, a slider's thumb, a draggable item, a handle. */
const DRAGGABLE_SELECTOR = "canvas, [role='slider'], [draggable='true'], [data-slot$='handle'], [aria-roledescription='sortable'], [aria-roledescription='draggable']";

/** How long a press's consequences (a debounce, an animation, a demo timer) get to run out. */
const AFTER_PRESS_MS = 1_000;

/** The sweep's bounds: enough for a composite's toolbar, popups and first rows; bounded for long grids. */
export interface ControlSweepBounds {
	readonly maxPresses: number;
	readonly maxKeyboardControls: number;
	readonly maxDrags: number;
}

export const DEFAULT_CONTROL_SWEEP_BOUNDS: ControlSweepBounds = { maxPresses: 64, maxKeyboardControls: 16, maxDrags: 8 };

function pressables(): HTMLElement[] {
	return PRESSABLE_ROLES.flatMap((role: string): HTMLElement[] => screen.queryAllByRole(role)).filter(
		(element: HTMLElement): boolean => !element.hasAttribute("disabled") && element.getAttribute("aria-disabled") !== "true",
	);
}

function typeableFields(): (HTMLInputElement | HTMLTextAreaElement)[] {
	return [...document.body.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].filter(
		(field): boolean => !field.disabled && !field.readOnly && !(field instanceof HTMLInputElement && UNTYPED_INPUT_TYPES.has(field.type)),
	);
}

async function passTime(ms: number): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(ms);
	});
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

function typeIntoNewFields(typed: WeakSet<Element>): void {
	for (const field of typeableFields()) {
		if (typed.has(field) || !field.isConnected) {
			continue;
		}
		typed.add(field);
		act((): void => {
			fireEvent.focus(field);
			for (const value of TYPED_VALUES) {
				fireEvent.change(field, { target: { value } });
			}
			fireEvent.keyDown(field, { key: "ArrowDown" });
			fireEvent.keyDown(field, { key: "Enter" });
			fireEvent.blur(field);
		});
	}
}

function pressReaderKeys(limit: number): void {
	for (const target of pressables().slice(0, limit)) {
		if (!target.isConnected) {
			continue;
		}
		act((): void => {
			target.focus();
			for (const key of READER_KEYS) {
				fireEvent.keyDown(target, { key });
				fireEvent.keyUp(target, { key });
			}
			fireEvent.keyDown(target, { key: "F10", shiftKey: true });
			fireEvent.contextMenu(target);
		});
	}
}

function dragEverySurface(limit: number): void {
	for (const surface of [...document.body.querySelectorAll<HTMLElement>(DRAGGABLE_SELECTOR)].slice(0, limit)) {
		act((): void => {
			fireEvent.pointerDown(surface, { pointerId: 1, button: 0, buttons: 1, clientX: 10, clientY: 10, pointerType: "mouse", isPrimary: true });
			fireEvent.pointerMove(surface, { pointerId: 1, buttons: 1, clientX: 40, clientY: 30, pointerType: "mouse", isPrimary: true });
			fireEvent.pointerMove(surface, { pointerId: 1, buttons: 1, clientX: 80, clientY: 60, pointerType: "mouse", isPrimary: true });
			fireEvent.pointerUp(surface, { pointerId: 1, button: 0, clientX: 80, clientY: 60, pointerType: "mouse", isPrimary: true });
		});
	}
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
function hoverEveryControl(limit: number): void {
	for (const target of pressables().slice(0, limit)) {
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

/** Uses every control of what is on screen, within `bounds`. */
export async function sweepEveryControl(bounds: ControlSweepBounds = DEFAULT_CONTROL_SWEEP_BOUNDS): Promise<void> {
	await passTime(AFTER_PRESS_MS);
	// jsdom never loads an image: report each one loaded, so spinners give way to the picture.
	settleEveryImage("load");
	await passTime(AFTER_PRESS_MS);
	const typed = new WeakSet<Element>();
	typeIntoNewFields(typed);
	for (let step = 0; step < bounds.maxPresses; step += 1) {
		const target = pressables().at(step);
		if (target === undefined) {
			break;
		}
		act((): void => {
			target.focus();
		});
		pressLikeAMouse(target);
		typeIntoNewFields(typed);
		await passTime(AFTER_PRESS_MS);
	}
	pressReaderKeys(bounds.maxKeyboardControls);
	nudgeEverySlider();
	hoverEveryControl(bounds.maxKeyboardControls);
	scrollEveryScroller();
	dragEverySurface(bounds.maxDrags);
	await passTime(AFTER_PRESS_MS);
	// Then a network that fails: every image reports an error, so fallbacks (initials, placeholders) show.
	settleEveryImage("error");
	await passTime(AFTER_PRESS_MS);
	// Escape at whatever holds focus, or at the page when nothing does (`:focus` matches nothing then).
	fireEvent.keyDown(document.querySelector(":focus") ?? document.body, { key: "Escape" });
	await passTime(AFTER_PRESS_MS);
}
