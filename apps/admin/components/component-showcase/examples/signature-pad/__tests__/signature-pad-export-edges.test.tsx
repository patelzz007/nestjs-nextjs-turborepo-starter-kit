// @vitest-environment jsdom
// The export edges: a blank pad exports at just its padding, and the upload example attaches nothing when the canvas
// cannot encode the signature.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SignaturePad12Example } from "@/components/component-showcase/examples/signature-pad/signature-pad-12";
import { exportedSize } from "@/components/component-showcase/examples/signature-pad/signature-pad-5";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** The export padding on each side (16px), twice. */
const PADDING_BOTH_SIDES_PX = 32;
const STROKE: readonly (readonly [number, number])[] = [
	[10, 20],
	[40, 35],
	[80, 25],
];
const MOUSE = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, pressure: 0.5 };

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

function noBlob(callback: BlobCallback): void {
	callback(null);
}

describe("signature pad export edges", (): void => {
	installJsdomUiShims();

	it("sizes a blank pad's export by its padding alone", (): void => {
		expect(exportedSize([])).toEqual({ width: PADDING_BOTH_SIDES_PX, height: PADDING_BOTH_SIDES_PX });
	});

	it("attaches nothing when the canvas cannot encode the signature", async (): Promise<void> => {
		vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(noBlob);
		render(<SignaturePad12Example />, { wrapper: UiKitTestProviders });
		const area = document.querySelector<HTMLElement>("[data-slot=signature-pad-area]");
		if (area === null) {
			throw new Error("no signature area");
		}
		act((): void => {
			const [first, ...rest] = STROKE;
			if (first === undefined) {
				return;
			}
			const [startX, startY] = first;
			fireEvent.pointerDown(area, { ...MOUSE, clientX: startX, clientY: startY });
			for (const [clientX, clientY] of rest) {
				fireEvent.pointerMove(area, { ...MOUSE, clientX, clientY });
			}
			fireEvent.pointerUp(area, { ...MOUSE, clientX: 0, clientY: 0 });
		});

		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Attach as PNG" }));
			await Promise.resolve();
		});

		expect(screen.getByRole("status").textContent).toBe("");
	});
});
