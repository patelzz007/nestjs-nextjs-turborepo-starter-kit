// @vitest-environment jsdom
// Exporting a signature. As SVG: the frame follows a fixed size, an uncropped canvas, an empty pad or the padded ink,
// and an empty background or an empty stroke adds nothing. As a raster (through a stand-in 2D context, which jsdom
// lacks): each stroke is painted in its own colour, a JPEG gets the page colour behind it (it has no transparency),
// an explicit background wins, and a Blob comes back for uploads.
import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import {
	SignaturePad,
	SignaturePadArea,
	getSignaturePadStrokePath,
	serializeSignaturePad,
	signaturePadToBlob,
	signaturePadToDataURL,
	signaturePadToSVG,
	type SignaturePadApi,
	type SignaturePadStroke,
} from "../signature-pad";

const STROKE: SignaturePadStroke = {
	points: [
		[10, 10, 2],
		[40, 20, 2.5],
		[80, 15, 2],
	],
};

/** STROKE with the same start, ink and count, ending elsewhere: a real edit, not a copy. */
const MOVED_END: SignaturePadStroke = {
	points: [
		[10, 10, 2],
		[40, 20, 2.5],
		[80, 16, 2],
	],
};

/** The viewBox of an exported SVG, as numbers. */
function viewBox(svg: string): readonly number[] {
	const match = /viewBox="(?<box>[^"]+)"/u.exec(svg);
	return (match?.groups?.box ?? "").split(" ").map(Number);
}

describe("signaturePadToSVG framing", () => {
	it("uses a fixed size as given", () => {
		expect(viewBox(signaturePadToSVG([STROKE], { width: 300, height: 100 }))).toEqual([0, 0, 300, 100]);
	});

	it("frames an empty pad at the fallback size, or at the size given", () => {
		const [, , fallbackWidth] = viewBox(signaturePadToSVG([]));
		expect(fallbackWidth).toBeGreaterThan(0);
		const [, , width] = viewBox(signaturePadToSVG([], { width: 120 }));
		expect(width).toBe(120);
	});

	it("keeps the origin for an uncropped export, and crops to the padded ink otherwise", () => {
		const [x, y] = viewBox(signaturePadToSVG([STROKE], { crop: false }));
		expect([x, y]).toEqual([0, 0]);
		const [, , uncroppedFixedWidth] = viewBox(signaturePadToSVG([STROKE], { crop: false, width: 500 }));
		expect(uncroppedFixedWidth).toBe(500);
		const [cropX] = viewBox(signaturePadToSVG([STROKE], { padding: 0 }));
		expect(cropX).toBeGreaterThan(0);
	});

	it("leaves the background out when it is empty, and draws nothing for an empty stroke", () => {
		expect(signaturePadToSVG([STROKE], { background: "" })).not.toContain("<rect");
		expect(signaturePadToSVG([{ points: [] }])).not.toContain("<path");
	});
});

/** What the stand-in 2D context was asked to paint: each fill's colour, and each background rectangle's. */
const painted: { fills: string[]; backgrounds: string[] } = { fills: [], backgrounds: [] };

/** A 2D context that records what it paints (jsdom has none without a native canvas package). */
class RecordingContext {
	public fillStyle = "";
	public scale(): void {
		return;
	}
	public translate(): void {
		return;
	}
	public fillRect(): void {
		painted.backgrounds.push(this.fillStyle);
	}
	public fill(): void {
		painted.fills.push(this.fillStyle);
	}
}

function recordingContext(): RecordingContext {
	return new RecordingContext();
}

class Path2DStandIn {
	public constructor(public readonly description?: string) {}
}

function dataUrlOf(this: HTMLCanvasElement, type?: string): string {
	return `data:${type ?? "image/png"};base64,`;
}

function blobOf(this: HTMLCanvasElement, callback: (blob: Blob | null) => void, type?: string): void {
	callback(new Blob([], { type: type ?? "image/png" }));
}

/** The canvas members replaced for these tests, with what they were. */
const CANVAS_MEMBERS: readonly ["getContext", "toDataURL", "toBlob"] = ["getContext", "toDataURL", "toBlob"];
const originals = new Map<string, PropertyDescriptor | undefined>();

describe("raster exports from the pad", () => {
	beforeEach((): void => {
		painted.fills = [];
		painted.backgrounds = [];
		for (const member of CANVAS_MEMBERS) {
			originals.set(member, Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, member));
		}
		Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, writable: true, value: recordingContext });
		Object.defineProperty(HTMLCanvasElement.prototype, "toDataURL", { configurable: true, writable: true, value: dataUrlOf });
		Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", { configurable: true, writable: true, value: blobOf });
		Object.defineProperty(globalThis, "Path2D", { configurable: true, writable: true, value: Path2DStandIn });
		document.documentElement.style.setProperty("--background", "white");
	});

	afterEach((): void => {
		cleanup();
		for (const member of CANVAS_MEMBERS) {
			const original = originals.get(member);
			if (original === undefined) {
				Reflect.deleteProperty(HTMLCanvasElement.prototype, member);
			} else {
				Object.defineProperty(HTMLCanvasElement.prototype, member, original);
			}
		}
		Reflect.deleteProperty(globalThis, "Path2D");
		document.documentElement.style.removeProperty("--background");
	});

	function renderPad(value: SignaturePadStroke[]): React.RefObject<SignaturePadApi | null> {
		const apiRef = React.createRef<SignaturePadApi>();
		render(
			<SignaturePad apiRef={apiRef} defaultValue={value}>
				<SignaturePadArea />
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		return apiRef;
	}

	it("paints each stroke in its own colour, and gives a JPEG the page colour behind it", () => {
		const apiRef = renderPad([STROKE, { ...STROKE, color: "red" }, { points: [] }]);

		expect(apiRef.current?.toDataURL({ type: "image/jpeg" })).toBe("data:image/jpeg;base64,");
		expect(painted.fills).toContain("red");
		expect(painted.fills).toHaveLength(2);
		expect(painted.backgrounds).toHaveLength(1);
	});

	it("lets an explicit background win, paints no background on a PNG, and hands a Blob back", async () => {
		const apiRef = renderPad([STROKE]);

		apiRef.current?.toDataURL({ background: "black" });
		expect(painted.backgrounds).toEqual(["black"]);
		apiRef.current?.toDataURL();
		expect(painted.backgrounds).toEqual(["black"]);
		await expect(apiRef.current?.toBlob({ type: "image/webp" })).resolves.toBeInstanceOf(Blob);
		expect(apiRef.current?.toSVG({ crop: false })).toContain("<svg");
	});

	it("exports without a pad: a JPEG takes the page colour, else the paper fallback, and a PNG and a Blob default their type", async () => {
		expect(signaturePadToDataURL([STROKE], { type: "image/jpeg" })).toBe("data:image/jpeg;base64,");
		expect(painted.backgrounds).toEqual(["white"]);

		document.documentElement.style.removeProperty("--background");
		expect(serializeSignaturePad([STROKE], "jpeg")).toBe("data:image/jpeg;base64,");
		expect(painted.backgrounds).toHaveLength(2);
		expect(painted.backgrounds.at(-1)).not.toBe("");

		expect(serializeSignaturePad([STROKE], "png")).toBe("data:image/png;base64,");
		await expect(signaturePadToBlob([STROKE])).resolves.toHaveProperty("type", "image/png");
	});

	it("paints no ink and no background when the canvas has no 2D context", () => {
		Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, writable: true, value: noContext });
		expect(signaturePadToDataURL([STROKE], { type: "image/jpeg" })).toBe("data:image/jpeg;base64,");
		expect(painted.fills).toEqual([]);
	});
});

function noContext(): null {
	return null;
}

describe("getSignaturePadStrokePath", () => {
	it("draws a dot for one point, keeps the last direction over a repeated point, and splits at a sharp corner", () => {
		expect(getSignaturePadStrokePath({ points: [[5, 5, 2]] })).toMatch(/^M/u);

		const repeated = getSignaturePadStrokePath({
			points: [
				[0, 0, 2],
				[0, 0, 2],
				[0, 0, 2],
			],
		});
		expect(repeated).toContain("Z");

		const straight = getSignaturePadStrokePath({
			points: [
				[0, 0, 2],
				[50, 0, 2],
				[100, 0, 2],
			],
		});
		const cornered = getSignaturePadStrokePath({
			points: [
				[0, 0, 2],
				[50, 0, 2],
				[0, 5, 2],
			],
		});
		// One closed outline straight on; a hairpin is drawn as two.
		expect(straight.split("Z")).toHaveLength(2);
		expect(cornered.split("Z")).toHaveLength(3);
	});
});

describe("a controlled pad's value", () => {
	function Controlled({ value }: { readonly value: SignaturePadStroke[] }): React.JSX.Element {
		return (
			<SignaturePad value={value} apiRef={controlledApi}>
				<SignaturePadArea />
			</SignaturePad>
		);
	}
	const controlledApi = React.createRef<SignaturePadApi>();

	function deepCopy(strokes: readonly SignaturePadStroke[]): SignaturePadStroke[] {
		return strokes.map((stroke): SignaturePadStroke => ({ ...stroke, points: stroke.points.map((point) => [...point]) }));
	}

	/** A form-library-like parent: it stores a deep copy of every change, never the pad's own arrays. */
	function CopyingParent({ override }: { readonly override?: SignaturePadStroke[] }): React.JSX.Element {
		const [value, setValue] = React.useState<SignaturePadStroke[]>([STROKE]);
		const handleChange = React.useCallback((next: SignaturePadStroke[]): void => {
			setValue(deepCopy(next));
		}, []);
		return (
			<SignaturePad value={override ?? value} onValueChange={handleChange} apiRef={controlledApi}>
				<SignaturePadArea />
			</SignaturePad>
		);
	}

	afterEach((): void => {
		cleanup();
	});

	it("keeps its history when the parent stores a deep copy of each change", () => {
		render(<CopyingParent />, { wrapper: UiKitTestProviders });
		act((): void => {
			controlledApi.current?.clear();
		});
		expect(controlledApi.current?.canUndo).toBe(true);
		act((): void => {
			controlledApi.current?.undo();
		});
		// The parent now holds a copy of STROKE, not STROKE itself: still the value the history leads to.
		expect(controlledApi.current?.strokes.at(0)).not.toBe(STROKE);
		expect(controlledApi.current?.canRedo).toBe(true);
	});

	it("voids the history for an outside stroke of another ink, or one ending elsewhere", () => {
		const { rerender } = render(<CopyingParent />, { wrapper: UiKitTestProviders });
		act((): void => {
			controlledApi.current?.clear();
		});
		act((): void => {
			controlledApi.current?.undo();
		});
		expect(controlledApi.current?.canRedo).toBe(true);

		rerender(<CopyingParent override={[{ ...STROKE, color: "red" }]} />);
		expect(controlledApi.current?.canRedo).toBe(false);

		rerender(<CopyingParent />);
		expect(controlledApi.current?.canRedo).toBe(true);
		rerender(<CopyingParent override={[MOVED_END]} />);
		expect(controlledApi.current?.canRedo).toBe(false);
	});

	it("voids its history for a real change from outside", () => {
		const first: SignaturePadStroke[] = [STROKE];
		const { rerender } = render(<Controlled value={first} />, { wrapper: UiKitTestProviders });
		const copy: SignaturePadStroke[] = [{ points: STROKE.points.map((point) => [...point]) }];
		rerender(<Controlled value={copy} />);
		expect(controlledApi.current?.strokes).toHaveLength(1);

		// Same count, different ink: a real change from outside.
		rerender(<Controlled value={[{ ...STROKE, color: "red" }]} />);
		expect(controlledApi.current?.canUndo).toBe(false);
		// Another count: a real change too.
		rerender(<Controlled value={[STROKE, STROKE]} />);
		expect(controlledApi.current?.canUndo).toBe(false);
		// Same count, different points.
		rerender(<Controlled value={[STROKE, { points: [[1, 1, 1]] }]} />);
		expect(controlledApi.current?.strokes).toHaveLength(2);
	});
});
