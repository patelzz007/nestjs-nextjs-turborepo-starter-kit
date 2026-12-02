// @vitest-environment jsdom
// The pad at its input and handle edges. Its parts throw outside a pad. A controlled value handed back as a copy that
// shares its strokes is not an outside change. The imperative handle stays one object across a render that changes
// nothing and is rebuilt when read-only flips; an export before the area mounts takes the caller's options as they
// are; an area with no computed ink colour exports without one. A fast pen's coalesced samples all count, an engine
// that cannot list them falls back to the event, and an unknown pointer type draws as a mouse. A frame that runs after
// the stroke ended paints nothing; a lift on the last point adds no tail; an allowed pointer type draws; a
// zero-size layout box maps at scale one; and focusing the hidden form input focuses the pad.
import { act, cleanup, createEvent, fireEvent, render, renderHook, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { SignaturePad, SignaturePadArea, SignaturePadControls, useSignaturePad, type SignaturePadApi, type SignaturePadStroke } from "../signature-pad";

const LABELS = UI_KIT_LABELS_EN.signaturePad;
const PEN = { pointerId: 4, pointerType: "pen", isPrimary: true, button: 0 };
const STROKE: SignaturePadStroke = {
	points: [
		[10, 10, 2],
		[40, 30, 2],
	],
};

type OnValue = (strokes: SignaturePadStroke[]) => void;

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function quiet(): void {
	return;
}

function area(): HTMLElement {
	return screen.getByRole("application", { name: LABELS.area });
}

function draw(target: HTMLElement, pointer: Record<string, number | string | boolean>, from: readonly [number, number], to: readonly [number, number]): void {
	act((): void => {
		fireEvent.pointerDown(target, { ...pointer, clientX: from.at(0), clientY: from.at(1), timeStamp: 0 });
		fireEvent.pointerMove(target, { ...pointer, clientX: to.at(0), clientY: to.at(1), timeStamp: 16 });
		fireEvent.pointerUp(target, { ...pointer, clientX: to.at(0), clientY: to.at(1), timeStamp: 32 });
	});
}

function lastStrokes(onValueChange: ReturnType<typeof vi.fn<OnValue>>): SignaturePadStroke[] {
	const call = onValueChange.mock.lastCall;
	if (call === undefined) {
		throw new Error("no stroke committed");
	}
	const [strokes] = call;
	return strokes;
}

describe("signature pad parts outside a pad", () => {
	it("throw from the hook and from a part", (): void => {
		vi.spyOn(console, "error").mockImplementation(quiet);

		expect((): void => {
			renderHook((): SignaturePadApi => useSignaturePad());
		}).toThrow(/useSignaturePad must be used within a SignaturePad/u);
		expect((): void => {
			render(<SignaturePadArea />, { wrapper: UiKitTestProviders });
		}).toThrow(/must be used within a SignaturePad/u);
		expect((): void => {
			render(<SignaturePadControls />, { wrapper: UiKitTestProviders });
		}).toThrow(/SignaturePadControls must be used within a SignaturePad/u);
	});
});

describe("the controlled value and the handle", () => {
	it("keeps undo through a copy of the value that shares its strokes", (): void => {
		function UndoProbe(): React.JSX.Element {
			const { canUndo } = useSignaturePad();
			return <output>{canUndo ? "can undo" : "nothing to undo"}</output>;
		}
		function Controlled(): React.JSX.Element {
			const [value, setValue] = React.useState<SignaturePadStroke[]>([]);
			const handleChange = React.useCallback((next: SignaturePadStroke[]): void => {
				// A store handing back its own copy of the list, strokes shared.
				setValue([...next]);
			}, []);
			return (
				<SignaturePad value={value} onValueChange={handleChange}>
					<SignaturePadArea />
					<UndoProbe />
				</SignaturePad>
			);
		}
		render(<Controlled />, { wrapper: UiKitTestProviders });
		draw(area(), PEN, [10, 10], [60, 40]);
		draw(area(), PEN, [10, 60], [60, 90]);

		expect(screen.getByText("can undo")).toBeDefined();
	});

	it("hands a new ref callback the same handle while nothing changed, and a new one once read-only flips", (): void => {
		const handles: SignaturePadApi[] = [];
		// A fresh callback per render, as an inline `apiRef={(handle) => …}` is: React re-attaches it each time.
		function tracker(): (handle: SignaturePadApi | null) => void {
			return (handle: SignaturePadApi | null): void => {
				if (handle !== null) {
					handles.push(handle);
				}
			};
		}
		const { rerender } = render(
			<SignaturePad defaultValue={[STROKE]} apiRef={tracker()}>
				<SignaturePadArea />
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		rerender(
			<SignaturePad defaultValue={[STROKE]} apiRef={tracker()}>
				<SignaturePadArea />
			</SignaturePad>,
		);
		rerender(
			<SignaturePad defaultValue={[STROKE]} apiRef={tracker()} readOnly>
				<SignaturePadArea />
			</SignaturePad>,
		);

		expect(handles.length).toBe(3);
		expect(new Set(handles).size).toBe(2);
	});

	it("exports with the caller's options before the area mounts, and without ink when the area has no colour", (): void => {
		const apiRef = React.createRef<SignaturePadApi>();
		const { rerender } = render(<SignaturePad defaultValue={[STROKE]} apiRef={apiRef} />, { wrapper: UiKitTestProviders });
		expect(apiRef.current?.toSVG({ color: "teal" })).toContain('fill="teal"');

		rerender(
			<SignaturePad defaultValue={[STROKE]} apiRef={apiRef}>
				<SignaturePadArea />
			</SignaturePad>,
		);
		vi.spyOn(window, "getComputedStyle").mockReturnValue(document.createElement("div").style);

		expect(apiRef.current?.toSVG()).toContain("<path");
	});
});

describe("pointer input", () => {
	it("counts a fast pen's coalesced samples, and falls back to the event where they cannot be listed", (): void => {
		const onValueChange = vi.fn<OnValue>();
		render(
			<SignaturePad onValueChange={onValueChange}>
				<SignaturePadArea />
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		const target = area();
		act((): void => {
			fireEvent.pointerDown(target, { ...PEN, clientX: 10, clientY: 10, timeStamp: 0 });
		});
		const coalesced = createEvent.pointerMove(target, { ...PEN, clientX: 90, clientY: 50, timeStamp: 24 });
		const samples = [new PointerEvent("pointermove", { ...PEN, clientX: 40, clientY: 30 }), new PointerEvent("pointermove", { ...PEN, clientX: 90, clientY: 50 })];
		Object.defineProperty(coalesced, "getCoalescedEvents", { value: (): PointerEvent[] => samples });
		const refusing = createEvent.pointerMove(target, { ...PEN, clientX: 120, clientY: 70, timeStamp: 40 });
		Object.defineProperty(coalesced, "timeStamp", { value: 24 });
		Object.defineProperty(refusing, "getCoalescedEvents", {
			value: (): PointerEvent[] => {
				throw new Error("not supported");
			},
		});
		act((): void => {
			fireEvent(target, coalesced);
			fireEvent(target, refusing);
			fireEvent.pointerUp(target, { ...PEN, clientX: 120, clientY: 70, timeStamp: 56 });
		});

		const [stroke] = lastStrokes(onValueChange);
		expect(stroke?.points.length).toBeGreaterThanOrEqual(3);
	});

	it("draws an unknown pointer type as a mouse, and an allowed pointer type at all", (): void => {
		const onValueChange = vi.fn<OnValue>();
		render(
			<SignaturePad onValueChange={onValueChange} pointerTypes={["mouse", "pen"]}>
				<SignaturePadArea />
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		draw(area(), { ...PEN, pointerType: "laser" }, [10, 10], [60, 40]);
		draw(area(), PEN, [10, 60], [60, 90]);

		expect(lastStrokes(onValueChange)).toHaveLength(2);
	});

	it("paints nothing from a frame that runs after the stroke ended, and adds no tail on the last point", async (): Promise<void> => {
		vi.stubGlobal("cancelAnimationFrame", quiet);
		const onValueChange = vi.fn<OnValue>();
		render(
			<SignaturePad onValueChange={onValueChange}>
				<SignaturePadArea />
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		const target = area();
		act((): void => {
			fireEvent.pointerDown(target, { ...PEN, clientX: 10, clientY: 10, timeStamp: 0 });
			fireEvent.pointerUp(target, { ...PEN, clientX: 10, clientY: 10, timeStamp: 16 });
		});
		await act(
			(): Promise<void> =>
				new Promise<void>((resolve): void => {
					requestAnimationFrame((): void => {
						resolve();
					});
				}),
		);

		const [stroke] = lastStrokes(onValueChange);
		expect(stroke?.points).toHaveLength(1);
		expect(target.querySelector("svg path:last-of-type")?.getAttribute("d")).toBe("");
	});

	// Regression: a zero layout width over a non-zero rect made the ink origin `clientLeft × Infinity`, so every point was NaN.
	it("maps a zero-size layout box at scale one, with real coordinates", (): void => {
		const onValueChange = vi.fn<OnValue>();
		render(
			<SignaturePad onValueChange={onValueChange}>
				<SignaturePadArea />
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		const target = area();
		vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 200));
		Object.defineProperty(target, "offsetWidth", { configurable: true, value: 0 });
		Object.defineProperty(target, "offsetHeight", { configurable: true, value: 0 });
		draw(target, PEN, [100, 100], [200, 120]);

		const [first] = lastStrokes(onValueChange).at(0)?.points ?? [];
		expect(first?.at(0)).toBe(100);
	});
});

describe("the hidden form input", () => {
	it("hands its focus to the pad", (): void => {
		render(
			<SignaturePad name="signature" required>
				<SignaturePadArea />
			</SignaturePad>,
			{ wrapper: UiKitTestProviders },
		);
		const input = document.querySelector<HTMLInputElement>('input[name="signature"]');
		if (input === null) {
			throw new Error("no form input");
		}
		act((): void => {
			fireEvent.focus(input);
		});

		expect(document.activeElement).toBe(area());
	});
});
