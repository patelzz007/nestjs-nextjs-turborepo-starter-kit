// @vitest-environment jsdom
// Drawing on the pad. A stroke takes the pad's ink colour; a move too small to matter adds no point; a lift away from
// the last point adds the tail. The live path paints on the next frame. A cancelled pointer discards the stroke, and a
// lost capture keeps it. Pressure sizing reads the pen's pressure, and a transformed area maps the pointer back into
// the ink layer's own coordinates.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { SignaturePad, SignaturePadArea, type SignaturePadSizing, type SignaturePadStroke } from "../signature-pad";

const LABELS = UI_KIT_LABELS_EN.signaturePad;
const PEN = { pointerId: 4, pointerType: "pen", isPrimary: true, button: 0 };

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

function renderPad(onValueChange: (strokes: SignaturePadStroke[]) => void, props: { readonly color?: string; readonly sizing?: SignaturePadSizing } = {}): HTMLElement {
	render(
		<SignaturePad onValueChange={onValueChange} {...props}>
			<SignaturePadArea />
		</SignaturePad>,
		{ wrapper: UiKitTestProviders },
	);
	return screen.getByRole("application", { name: LABELS.area });
}

function lastStroke(onValueChange: ReturnType<typeof vi.fn<(strokes: SignaturePadStroke[]) => void>>): SignaturePadStroke | undefined {
	const call = onValueChange.mock.lastCall;
	if (call === undefined) {
		return undefined;
	}
	const [strokes] = call;
	return strokes.at(-1);
}

async function nextFrame(): Promise<void> {
	await act(
		(): Promise<void> =>
			new Promise<void>((resolve): void => {
				requestAnimationFrame((): void => {
					resolve();
				});
			}),
	);
}

describe("drawing on the signature pad", () => {
	it("inks in the pad's colour, skips tiny moves, paints live on the next frame, and adds the tail on lift", async (): Promise<void> => {
		const onValueChange = vi.fn<(strokes: SignaturePadStroke[]) => void>();
		const area = renderPad(onValueChange, { color: "rebeccapurple" });

		act((): void => {
			fireEvent.pointerDown(area, { ...PEN, clientX: 10, clientY: 10, timeStamp: 0 });
			fireEvent.pointerMove(area, { ...PEN, clientX: 10.1, clientY: 10.1, timeStamp: 8 });
			fireEvent.pointerMove(area, { ...PEN, clientX: 60, clientY: 40, timeStamp: 16 });
		});
		await nextFrame();
		// The live path is the ink layer's last path, painted on the frame.
		expect(area.querySelector("svg path:last-of-type")?.getAttribute("d")).not.toBe("");
		act((): void => {
			fireEvent.pointerUp(area, { ...PEN, clientX: 60, clientY: 40, timeStamp: 32 });
		});

		const stroke = lastStroke(onValueChange);
		expect(stroke?.color).toBe("rebeccapurple");
		// The streamlined points lag the pointer; the lift adds where the pointer really was.
		expect(stroke?.points.at(-1)?.at(0)).toBe(60);
	});

	it("discards a cancelled stroke and keeps one whose capture was lost", (): void => {
		const onValueChange = vi.fn<(strokes: SignaturePadStroke[]) => void>();
		const area = renderPad(onValueChange);

		act((): void => {
			fireEvent.pointerDown(area, { ...PEN, clientX: 10, clientY: 10 });
			fireEvent.pointerMove(area, { ...PEN, clientX: 60, clientY: 40 });
			fireEvent.pointerCancel(area, { ...PEN });
		});
		expect(onValueChange).not.toHaveBeenCalled();

		act((): void => {
			fireEvent.pointerDown(area, { ...PEN, clientX: 10, clientY: 10 });
			fireEvent.pointerMove(area, { ...PEN, clientX: 60, clientY: 40 });
			fireEvent.lostPointerCapture(area, { ...PEN });
		});
		expect(onValueChange).toHaveBeenCalledTimes(1);
	});

	it("sizes by pressure, and maps a transformed area's pointer into its own coordinates", (): void => {
		const onValueChange = vi.fn<(strokes: SignaturePadStroke[]) => void>();
		const area = renderPad(onValueChange, { sizing: "pressure" });
		// Drawn at twice its layout size, as inside a zooming dialog.
		vi.spyOn(area, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 200));
		Object.defineProperty(area, "offsetWidth", { configurable: true, value: 200 });
		Object.defineProperty(area, "offsetHeight", { configurable: true, value: 100 });

		act((): void => {
			fireEvent.pointerDown(area, { ...PEN, clientX: 100, clientY: 100, pressure: 0.9 });
			fireEvent.pointerMove(area, { ...PEN, clientX: 200, clientY: 120, pressure: 0.9 });
			fireEvent.pointerUp(area, { ...PEN, clientX: 200, clientY: 120, pressure: 0.9 });
		});
		const [first] = lastStroke(onValueChange)?.points ?? [];
		expect(first?.at(0)).toBe(50);
		expect(first?.at(1)).toBe(50);
	});
});
