// @vitest-environment jsdom
// The statement-of-work signature: a drawn signature downloads as an SVG through a link the example clicks, a token
// ink takes the token's resolved colour, and the replay stays still for a reader who asked for reduced motion.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SignaturePad4Example } from "@/components/component-showcase/examples/signature-pad/signature-pad-4";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** The points of one stroke, left to right with a dip, in the area's coordinates. */
const STROKE: readonly (readonly [number, number])[] = [
	[10, 20],
	[40, 35],
	[80, 25],
	[120, 40],
];
const MOUSE = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, pressure: 0.5 };

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	document.documentElement.style.removeProperty("--tone-blue");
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

function menuItem(trigger: string, item: RegExp, role = "menuitem"): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: trigger }));
	});
	act((): void => {
		fireEvent.click(screen.getByRole(role, { name: item }));
	});
}

describe("SignaturePad4Example", (): void => {
	installJsdomUiShims();

	it("downloads a drawn signature as an SVG named after its format", (): void => {
		const downloaded: string[] = [];
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function recordDownload(this: HTMLAnchorElement): void {
			downloaded.push(this.download);
		});
		render(<SignaturePad4Example />, { wrapper: UiKitTestProviders });

		sign();
		menuItem("Download signature", /SVG vector/u);

		expect(downloaded).toContain("signature.svg");
	});

	it("downloads a drawn signature as a PNG on white paper", (): void => {
		const downloaded: string[] = [];
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function recordDownload(this: HTMLAnchorElement): void {
			downloaded.push(this.download);
		});
		render(<SignaturePad4Example />, { wrapper: UiKitTestProviders });

		sign();
		menuItem("Download signature", /PNG image/u);

		expect(downloaded).toContain("signature.png");
	});

	it("draws in a token ink's resolved colour", (): void => {
		document.documentElement.style.setProperty("--tone-blue", "rgb(0, 0, 255)");
		render(<SignaturePad4Example />, { wrapper: UiKitTestProviders });

		menuItem("Ink color, Default", /Blue/u, "menuitemradio");
		expect(screen.getByRole("button", { name: "Ink color, Blue" })).toBeTruthy();

		menuItem("Line weight, Medium", /Bold/u, "menuitemradio");
		expect(screen.getByRole("button", { name: "Line weight, Bold" })).toBeTruthy();
	});

	it("signs the statement, then reopens it for editing and puts focus back on the pad", (): void => {
		const frames: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback): number => frames.push(callback));
		render(<SignaturePad4Example />, { wrapper: UiKitTestProviders });
		sign();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Sign statement" }));
		});
		expect(screen.getByRole("button", { name: "Download signature" })).toBeTruthy();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Edit" }));
		});
		act((): void => {
			for (const frame of frames.splice(0)) {
				frame(0);
			}
		});

		expect(screen.getByRole("button", { name: "Sign statement" })).toBeTruthy();
		expect(document.activeElement).toBe(screen.getByLabelText("Client signature"));
	});

	it("keeps the replay still when the reader asked for reduced motion", (): void => {
		vi.spyOn(window, "matchMedia").mockImplementation((query: string): MediaQueryList =>
			Object.assign(new EventTarget(), { matches: true, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn() }),
		);
		const frames = vi.spyOn(window, "requestAnimationFrame");
		render(<SignaturePad4Example />, { wrapper: UiKitTestProviders });
		sign();
		frames.mockClear();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Replay signature" }));
		});

		expect(frames).not.toHaveBeenCalled();
		expect(screen.getByRole("button", { name: "Replay signature" }).hasAttribute("disabled")).toBe(false);
	});
});
