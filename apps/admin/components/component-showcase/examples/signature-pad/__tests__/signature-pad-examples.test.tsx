// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEATURE_EXAMPLES as SIGNATURE_PAD_EXAMPLES } from "@/components/component-showcase/generated/examples/signature-pad";

import type { ShowcaseFeatureExample } from "@/components/component-showcase/showcase-feature";
import { SignaturePad3Example } from "@/components/component-showcase/examples/signature-pad/signature-pad-3";
import { SignaturePad6Example } from "@/components/component-showcase/examples/signature-pad/signature-pad-6";
import { SignaturePad8Example } from "@/components/component-showcase/examples/signature-pad/signature-pad-8";
import { SignaturePad11Example } from "@/components/component-showcase/examples/signature-pad/signature-pad-11";

// ── jsdom fidelity shims ────────────────────────────────────────────────────
// The pad observes its area's size; the menus and dialogs position popups.
// jsdom has neither layout API, and no 2D canvas for raster exports.

class NoopResizeObserver {
	public observe(): void {
		return;
	}
	public unobserve(): void {
		return;
	}
	public disconnect(): void {
		return;
	}
}

beforeEach(() => {
	vi.stubGlobal("ResizeObserver", NoopResizeObserver);
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("Signature Pad examples", () => {
	it.each(SIGNATURE_PAD_EXAMPLES.map((example: ShowcaseFeatureExample): [string, ShowcaseFeatureExample] => [example.id, example]))(
		"renders %s",
		(_id: string, example: ShowcaseFeatureExample) => {
			const { container } = render(<example.component />, { wrapper: UiKitTestProviders });

			expect(container.textContent).not.toBe("");
		},
	);

	it("typing a name enables adoption and announces the typed signature", () => {
		render(<SignaturePad6Example />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("tab", { name: "Type" }));
		const adopt = screen.getByRole("button", { name: "Adopt and sign" });
		expect(adopt.hasAttribute("disabled")).toBe(true);

		fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Maya Chen" } });
		fireEvent.click(adopt);

		expect(screen.getByRole("status").textContent).toBe("Typed signature adopted");
	});

	it("the dialog example opens its drawing area from the row's action", () => {
		render(<SignaturePad8Example />, { wrapper: UiKitTestProviders });
		expect(screen.queryByRole("dialog")).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "Add signature" }));

		expect(screen.getByRole("dialog", { name: "Draw your signature" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Save signature" }).hasAttribute("disabled")).toBe(true);
	});

	it("the dialog example saves a drawn signature, offers Edit, and removes it again", () => {
		render(<SignaturePad8Example />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("button", { name: "Add signature" }));

		const area = document.querySelector<HTMLElement>("[data-slot=signature-pad-area]");
		if (area === null) {
			throw new Error("the dialog draws a signature area");
		}
		const pen = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, pressure: 0.5 };
		act((): void => {
			fireEvent.pointerDown(area, { ...pen, clientX: 10, clientY: 20 });
			fireEvent.pointerMove(area, { ...pen, clientX: 60, clientY: 30 });
			fireEvent.pointerMove(area, { ...pen, clientX: 120, clientY: 25 });
			fireEvent.pointerUp(area, { ...pen, clientX: 120, clientY: 25 });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Save signature" }));
		});

		expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		});
		expect(screen.getByRole("button", { name: "Add signature" })).toBeTruthy();
	});

	it("the delivery example confirms once named and signed, then locks the pad", () => {
		render(<SignaturePad11Example />, { wrapper: UiKitTestProviders });
		fireEvent.change(screen.getByLabelText("Received by"), { target: { value: "  Maya Chen  " } });

		const area = screen.getByLabelText("Recipient signature");
		const pen = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, pressure: 0.5 };
		act((): void => {
			fireEvent.pointerDown(area, { ...pen, clientX: 10, clientY: 20 });
			fireEvent.pointerMove(area, { ...pen, clientX: 60, clientY: 30 });
			fireEvent.pointerUp(area, { ...pen, clientX: 60, clientY: 30 });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Confirm delivery" }));
		});

		expect(screen.getByRole("status").textContent).toBe("Delivered to Maya Chen");
		expect(screen.getByText("Delivered")).toBeTruthy();
		expect(screen.getByLabelText("Received by")).toHaveProperty("disabled", true);
	});

	it("submitting the form without a signature flags the signature field", () => {
		render(<SignaturePad3Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Submit" }));

		expect(screen.getByText("Sign above to continue.")).toBeTruthy();
		expect(screen.getByRole("status").textContent).toBe("");
	});
});
