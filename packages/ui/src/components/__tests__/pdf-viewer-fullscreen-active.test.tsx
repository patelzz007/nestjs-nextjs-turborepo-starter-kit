// @vitest-environment jsdom
// The PDF viewer while it fills the screen, and a file picker closed with nothing picked. In fullscreen the toggle is
// pressed and offers the way out. A picker that comes back empty reports nothing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { PdfViewer, type PdfViewerSource } from "../pdf-viewer";

const LABELS = UI_KIT_LABELS_EN.pdfViewer;
const SIGNED_SOURCE: PdfViewerSource = {
	kind: "url",
	url: "https://files.example/kyb/ssm?disposition=inline",
	downloadUrl: "https://files.example/kyb/ssm?disposition=attachment",
	fileName: "SSM certificate",
};

beforeEach((): void => {
	Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
	Object.defineProperty(navigator, "pdfViewerEnabled", { configurable: true, value: true });
});

afterEach((): void => {
	cleanup();
	Reflect.deleteProperty(document, "fullscreenElement");
	vi.restoreAllMocks();
});

describe("PdfViewer in fullscreen", () => {
	it("presses the toggle and offers to leave fullscreen", (): void => {
		const ref = React.createRef<HTMLElement>();
		render(<PdfViewer ref={ref} source={SIGNED_SOURCE} />, { wrapper: UiKitTestProviders });
		act((): void => {
			Object.defineProperty(document, "fullscreenElement", { configurable: true, value: ref.current });
			document.dispatchEvent(new Event("fullscreenchange"));
		});
		const toggle = screen.getByRole("button", { name: LABELS.exitFullscreen });
		expect(toggle.getAttribute("aria-pressed")).toBe("true");
	});
});

describe("PdfViewer file picker", () => {
	it("reports nothing when the picker comes back empty", (): void => {
		const onSourceChange = vi.fn<(source: PdfViewerSource) => void>();
		render(<PdfViewer source={null} onSourceChange={onSourceChange} />, { wrapper: UiKitTestProviders });
		const input = document.querySelector<HTMLInputElement>('input[type="file"]');
		if (input === null) {
			throw new Error("file input missing");
		}
		fireEvent.change(input, { target: { files: [] } });
		expect(onSourceChange).not.toHaveBeenCalled();
	});
});
