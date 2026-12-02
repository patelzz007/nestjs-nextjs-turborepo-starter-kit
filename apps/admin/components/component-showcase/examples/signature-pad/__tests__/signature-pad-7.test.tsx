// @vitest-environment jsdom
// The service agreement: signing needs both a drawn signature and the agreement ticked; once signed, the pad locks,
// the date shows and the status is announced; Start over clears all three.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { SignaturePad7Example } from "@/components/component-showcase/examples/signature-pad/signature-pad-7";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** The points of one stroke, in the area's coordinates. */
const STROKE: readonly (readonly [number, number])[] = [
	[10, 20],
	[60, 35],
	[120, 25],
];
const MOUSE = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, pressure: 0.5 };

afterEach((): void => {
	cleanup();
});

function sign(): void {
	const area = screen.getByLabelText("Client signature");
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
}

describe("SignaturePad7Example", (): void => {
	installJsdomUiShims();

	it("signs once a signature is drawn and the agreement ticked, and starts over", (): void => {
		render(<SignaturePad7Example />, { wrapper: UiKitTestProviders });
		const signButton = (): HTMLElement => screen.getByRole("button", { name: "Sign agreement" });
		expect(signButton()).toHaveProperty("disabled", true);

		sign();
		expect(signButton()).toHaveProperty("disabled", true);
		act((): void => {
			fireEvent.click(screen.getByRole("checkbox", { name: /I have read and agree/u }));
		});
		act((): void => {
			fireEvent.click(signButton());
		});

		expect(screen.getByRole("status").textContent).toBe("Agreement signed");
		expect(screen.getByText("Signed")).toBeTruthy();
		expect(screen.queryByText("Dated on signing")).toBeNull();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Start over" }));
		});
		expect(screen.getByText("Awaiting signature")).toBeTruthy();
		expect(screen.getByText("Dated on signing")).toBeTruthy();
		expect(signButton()).toHaveProperty("disabled", true);
	});
});
