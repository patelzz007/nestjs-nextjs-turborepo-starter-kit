// jsdom stand-ins for the browser APIs the UI kit's live examples touch. Used
// by the showcase's usage tests and the upload widget tests; call
// `installJsdomUiShims()` once per `describe`. Each caller still declares
// `// @vitest-environment jsdom` at the top of its own file.
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

// ── jsdom fidelity shims ────────────────────────────────────────────────────
// jsdom has no layout engine and no animation timeline. Popups and scroll areas
// observe element sizes, lazy media and scrollspies observe visibility, the command list
// scrolls the active item into view, responsive hooks read media queries and
// base-ui waits on `getAnimations()` before unmounting. Give them inert,
// spec-shaped stand-ins: sizes never change, everything is on screen, no media
// query matches and no animation is running.

type ResizeEntry = Pick<ResizeObserverEntry, "target" | "contentRect" | "borderBoxSize" | "contentBoxSize" | "devicePixelContentBoxSize">;
type ResizeCallback = (entries: readonly ResizeEntry[]) => void;

/** Reports each observed element's size once, as soon as it is observed (as a browser does); sizes never change after. */
class OnceResizeObserver {
	public constructor(private readonly _callback: ResizeCallback) {}

	public observe(target: Element): void {
		this._callback([{ target, contentRect: target.getBoundingClientRect(), borderBoxSize: [], contentBoxSize: [], devicePixelContentBoxSize: [] }]);
	}
	public unobserve(): void {
		return;
	}
	public disconnect(): void {
		return;
	}
}

type VisibleEntry = Pick<IntersectionObserverEntry, "isIntersecting" | "intersectionRatio" | "target" | "boundingClientRect" | "intersectionRect" | "rootBounds" | "time">;
type VisibleCallback = (entries: readonly VisibleEntry[]) => void;

/** Reports every observed element as fully on screen, as soon as it is observed. */
class OnScreenIntersectionObserver {
	public readonly root: Element | null = null;
	public readonly rootMargin: string = "0px";
	public readonly thresholds: readonly number[] = [];

	public constructor(private readonly _callback: VisibleCallback) {}

	public observe(target: Element): void {
		const bounds = target.getBoundingClientRect();
		this._callback([{ isIntersecting: true, intersectionRatio: 1, target, boundingClientRect: bounds, intersectionRect: bounds, rootBounds: null, time: 0 }]);
	}
	public unobserve(): void {
		return;
	}
	public disconnect(): void {
		return;
	}
	public takeRecords(): readonly VisibleEntry[] {
		return [];
	}
}

/** A media query that never changes: it never matches, or (for the matched variant) always does. */
class UnmatchedMediaQueryList extends EventTarget {
	public readonly matches: boolean = false;
	public onchange: ((event: Event) => void) | null = null;

	public constructor(public readonly media: string) {
		super();
	}

	/** Deprecated alias of `addEventListener("change")`, still called by some libraries. */
	public addListener(): void {
		return;
	}
	/** Deprecated alias of `removeEventListener("change")`. */
	public removeListener(): void {
		return;
	}
}

function unmatchedMediaQuery(query: string): UnmatchedMediaQueryList {
	return new UnmatchedMediaQueryList(query);
}

/** A media query that always matches: a phone, a coarse pointer, reduced motion and a dark scheme, all at once. */
class MatchedMediaQueryList extends UnmatchedMediaQueryList {
	public override readonly matches: boolean = true;
}

function matchedMediaQuery(query: string): MatchedMediaQueryList {
	return new MatchedMediaQueryList(query);
}

/**
 * Call after `installJsdomUiShims()`: every media query then matches, so a surface takes its other branch of each
 * one (the phone layout, touch targets, reduced motion, the dark scheme) instead of the desktop defaults.
 */
export function installMatchedMediaQueries(): void {
	beforeEach((): void => {
		vi.stubGlobal("matchMedia", matchedMediaQuery);
	});
}

/** Only the reduced-motion preference matches: the desktop layout, with motion turned down. */
function reducedMotionQuery(query: string): UnmatchedMediaQueryList {
	return query.includes("prefers-reduced-motion") ? new MatchedMediaQueryList(query) : new UnmatchedMediaQueryList(query);
}

/**
 * Call after `installJsdomUiShims()`: the reader asks for reduced motion and nothing else changes, for a surface whose
 * reduced-motion path is only reachable in its desktop layout.
 */
export function installReducedMotion(): void {
	beforeEach((): void => {
		vi.stubGlobal("matchMedia", reducedMotionQuery);
	});
}

function noopScrollIntoView(): void {
	return;
}

/** jsdom has no `Element.scrollTo` (the scrollspy scrolls its container to a section); there is no layout to scroll. */
function noopScrollTo(): void {
	return;
}

function noAnimations(): readonly Animation[] {
	return [];
}

/**
 * jsdom has no `Range.getClientRects` / `Range.getBoundingClientRect`, which the rich-text editor (ProseMirror)
 * measures the selection with to scroll it into view. Without layout, a range has no boxes: an element's own (empty)
 * list, and a zero-sized rectangle.
 */
function noRangeRects(): DOMRectList {
	return document.createElement("span").getClientRects();
}

function zeroRangeRect(): DOMRect {
	return new DOMRect();
}

/** Bytes per pixel of canvas image data: red, green, blue, alpha. */
const RGBA_CHANNELS = 4;

/**
 * A 2D canvas context that draws nothing: jsdom has no canvas (the signature pad rasterises its strokes into one to
 * export them, charts measure text on one). Every drawing call is accepted and ignored.
 */
class InertCanvasContext {
	public fillStyle = "#000000";
	public strokeStyle = "#000000";
	public lineWidth = 1;
	public font = "10px sans-serif";
	public textBaseline: CanvasTextBaseline = "alphabetic";

	public fillText(): void {
		return;
	}
	/** Blank pixels: nothing was drawn. (The emoji picker reads a blank probe as "draws everything", as it does a blocked canvas.) */
	public getImageData(_x: number, _y: number, width: number, height: number): Pick<ImageData, "data" | "width" | "height"> {
		return { data: new Uint8ClampedArray(width * height * RGBA_CHANNELS), width, height };
	}
	public scale(): void {
		return;
	}
	public translate(): void {
		return;
	}
	public setTransform(): void {
		return;
	}
	public save(): void {
		return;
	}
	public restore(): void {
		return;
	}
	public fillRect(): void {
		return;
	}
	public clearRect(): void {
		return;
	}
	public fill(): void {
		return;
	}
	public stroke(): void {
		return;
	}
	public beginPath(): void {
		return;
	}
	public closePath(): void {
		return;
	}
	public moveTo(): void {
		return;
	}
	public lineTo(): void {
		return;
	}
	public arc(): void {
		return;
	}
	public drawImage(): void {
		return;
	}
	public measureText(text: string): Pick<TextMetrics, "width"> {
		return { width: text.length };
	}
}

function inertCanvasContext(): InertCanvasContext {
	return new InertCanvasContext();
}

/** An empty PNG: what a blank canvas exports. */
const EMPTY_PNG_DATA_URL = "data:image/png;base64,";

function emptyCanvasDataUrl(): string {
	return EMPTY_PNG_DATA_URL;
}

function emptyCanvasBlob(callback: (blob: Blob | null) => void, type?: string): void {
	callback(new Blob([], { type: type ?? "image/png" }));
}

/** A drawing path: jsdom has no `Path2D`; the inert context ignores what it describes. */
class InertPath2D {
	public constructor(public readonly description?: string) {}
}

/** jsdom has no object URLs (downloads and previews of a generated file); each file gets a stable stand-in address. */
function fakeObjectUrl(): string {
	return "blob:jsdom/file";
}

function noopRevokeObjectUrl(): void {
	return;
}

/** A property replaced for one test, with what it was (undefined when it did not exist). */
interface ReplacedProperty {
	readonly target: object;
	readonly name: string;
	readonly original: PropertyDescriptor | undefined;
}

/** Properties replaced by the current test, put back after it. */
const replaced: ReplacedProperty[] = [];

/** Replaces `target[name]` for the current test, remembering the original (jsdom's or Node's own) to put back. */
function replaceForTest(target: object, name: string, value: object): void {
	replaced.push({ target, name, original: Object.getOwnPropertyDescriptor(target, name) });
	Object.defineProperty(target, name, { configurable: true, writable: true, value });
}

/** Puts back every property the current test replaced, newest first. */
function restoreReplaced(): void {
	for (const { target, name, original } of replaced.reverse()) {
		if (original === undefined) {
			Reflect.deleteProperty(target, name);
		} else {
			Object.defineProperty(target, name, original);
		}
	}
	replaced.length = 0;
}

/**
 * jsdom has no pointer capture (`setPointerCapture` and friends), which every drag starts with: a colour area, a
 * slider, a signature pad. Capture only routes later events to the element, and the tests fire them there anyway.
 */
function noopPointerCapture(): void {
	return;
}

function noPointerCapture(): boolean {
	return false;
}

/** jsdom has no `document.elementFromPoint` (the one-time-code input probes for a password manager's badge with it); without layout, no element lies under any point. */
function noElementAtPoint(): Element | null {
	return null;
}

/** A clipboard that keeps what was written: jsdom has no `navigator.clipboard`, which the copy buttons write to. */
class MemoryClipboard {
	private _text = "";

	public writeText(text: string): Promise<void> {
		this._text = text;
		return Promise.resolve();
	}
	public readText(): Promise<string> {
		return Promise.resolve(this._text);
	}
}

/** Web fonts that have already loaded: jsdom has no `document.fonts`, which the Diagram reads to re-measure its labels. */
const LOADED_FONTS: { readonly ready: Promise<void> } = { ready: Promise.resolve() };

/** Element methods jsdom lacks, installed on the prototype for the duration of each test. */
const ELEMENT_SHIM_NAMES: readonly ["scrollIntoView", "scrollTo", "getAnimations"] = ["scrollIntoView", "scrollTo", "getAnimations"];

/** Installs the jsdom shims before each test and removes them after it. Call once per `describe`. */
export function installJsdomUiShims(): void {
	beforeEach((): void => {
		vi.stubGlobal("ResizeObserver", OnceResizeObserver);
		vi.stubGlobal("IntersectionObserver", OnScreenIntersectionObserver);
		vi.stubGlobal("matchMedia", unmatchedMediaQuery);
		vi.stubGlobal("Path2D", InertPath2D);
		replaceForTest(HTMLCanvasElement.prototype, "getContext", inertCanvasContext);
		replaceForTest(HTMLCanvasElement.prototype, "toDataURL", emptyCanvasDataUrl);
		replaceForTest(HTMLCanvasElement.prototype, "toBlob", emptyCanvasBlob);
		replaceForTest(URL, "createObjectURL", fakeObjectUrl);
		replaceForTest(URL, "revokeObjectURL", noopRevokeObjectUrl);
		replaceForTest(Element.prototype, "setPointerCapture", noopPointerCapture);
		replaceForTest(Element.prototype, "releasePointerCapture", noopPointerCapture);
		replaceForTest(Element.prototype, "hasPointerCapture", noPointerCapture);
		Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: noopScrollIntoView });
		Object.defineProperty(Element.prototype, "scrollTo", { configurable: true, writable: true, value: noopScrollTo });
		Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, writable: true, value: noAnimations });
		Object.defineProperty(document, "fonts", { configurable: true, value: LOADED_FONTS });
		Object.defineProperty(document, "elementFromPoint", { configurable: true, writable: true, value: noElementAtPoint });
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: new MemoryClipboard() });
		Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, writable: true, value: noRangeRects });
		Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, writable: true, value: zeroRangeRect });
	});

	afterEach((): void => {
		cleanup();
		vi.unstubAllGlobals();
		Reflect.deleteProperty(document, "fonts");
		Reflect.deleteProperty(document, "elementFromPoint");
		restoreReplaced();
		Reflect.deleteProperty(navigator, "clipboard");
		Reflect.deleteProperty(Range.prototype, "getClientRects");
		Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
		for (const name of ELEMENT_SHIM_NAMES) {
			Reflect.deleteProperty(Element.prototype, name);
		}
	});
}
