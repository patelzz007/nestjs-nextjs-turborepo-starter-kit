// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { FileUpload1Example } from "@/components/component-showcase/examples/file-upload/file-upload-1";
import { FileUpload2Example } from "@/components/component-showcase/examples/file-upload/file-upload-2";
import { FileUpload4Example } from "@/components/component-showcase/examples/file-upload/file-upload-4";
import { FileUpload5Example } from "@/components/component-showcase/examples/file-upload/file-upload-5";
import { FileUpload10Example } from "@/components/component-showcase/examples/file-upload/file-upload-10";
import { BYTES_PER_MEGABYTE } from "@/components/component-showcase/examples/file-upload/file-upload-shared";

// ── jsdom has no object URLs ────────────────────────────────────────────────
// `useFileUpload` previews every picked file through `URL.createObjectURL` and
// revokes it on removal; jsdom implements neither, so give them inert stand-ins.

const PREVIEW_URL = "blob:gallery-test-preview";
const OBJECT_URL_METHODS: readonly ["createObjectURL", "revokeObjectURL"] = ["createObjectURL", "revokeObjectURL"];

function createPreviewUrl(): string {
	return PREVIEW_URL;
}

function revokePreviewUrl(): void {
	return;
}

beforeEach((): void => {
	Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createPreviewUrl });
	Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokePreviewUrl });
});

afterEach((): void => {
	for (const name of OBJECT_URL_METHODS) {
		Reflect.deleteProperty(URL, name);
	}
});

/** One byte past the avatar example's 2 MB limit. */
const OVERSIZED_AVATAR_BYTES = 2 * BYTES_PER_MEGABYTE + 1;
/** The simulated transfer's tick (300 ms) times the ticks to reach 100 % (10), with headroom. */
const SIMULATED_TRANSFER_DURATION_MS = 5000;

function imageFile(name: string, sizeBytes = 1): File {
	return new File([new Uint8Array(sizeBytes)], name, { type: "image/png" });
}

function pickFiles(input: HTMLElement, files: readonly File[]): void {
	fireEvent.change(input, { target: { files } });
}

describe("FileUpload interactions", (): void => {
	installJsdomUiShims();

	it("shows a picked image's name and clears it again on Remove (c-file-upload-1)", (): void => {
		render(<FileUpload1Example />, { wrapper: UiKitTestProviders });
		expect(screen.getByText("No image attached")).toBeDefined();

		pickFiles(screen.getByLabelText("Upload image file"), [imageFile("portrait.png")]);

		expect(screen.getByText("portrait.png")).toBeDefined();
		expect(screen.getByRole("button", { name: "Change image" })).toBeDefined();

		fireEvent.click(screen.getByRole("button", { name: "Remove portrait.png" }));

		expect(screen.getByText("No image attached")).toBeDefined();
		expect(screen.queryByText("portrait.png")).toBeNull();
	});

	it("shows a gallery tile's spinner until its image loads, previews it full size, and clears the gallery (c-file-upload-4)", async (): Promise<void> => {
		render(<FileUpload4Example />, { wrapper: UiKitTestProviders });
		const dropZone = screen.getByText("Upload images to gallery").closest<HTMLElement>("[data-slot]") ?? document.body;

		fireEvent.dragEnter(dropZone, { dataTransfer: { types: ["Files"], items: [], files: [] } });
		fireEvent.dragLeave(dropZone, { dataTransfer: { types: ["Files"], items: [], files: [] } });
		pickFiles(screen.getByLabelText("Gallery images"), [imageFile("beach.png"), imageFile("hills.png")]);
		// Three seeded images, and the two just picked.
		expect(screen.getByRole("heading", { level: 4 }).textContent).toBe("Gallery (5/10)");

		const [tile] = screen.getAllByAltText("beach.png");
		act((): void => {
			fireEvent.load(tile ?? document.body);
		});
		// next/image reports a load once the image has decoded, a tick later.
		await waitFor((): void => {
			const [loadedTile] = screen.getAllByAltText("beach.png");
			expect(loadedTile?.className).toContain("opacity-100");
		});

		fireEvent.click(screen.getByRole("button", { name: "View beach.png" }));
		const preview = screen.getByAltText("Preview");
		expect(preview.className).toContain("opacity-0");
		act((): void => {
			fireEvent.load(preview);
		});
		await waitFor((): void => {
			expect(screen.getByAltText("Preview").className).toContain("opacity-100");
		});
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

		fireEvent.click(screen.getByRole("button", { name: "Remove hills.png" }));
		fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
		expect(screen.queryByText(/^Gallery \(/u)).toBeNull();
	});

	it("rejects an oversized avatar with the labelled size error (c-file-upload-2)", (): void => {
		render(<FileUpload2Example />, { wrapper: UiKitTestProviders });

		pickFiles(screen.getByLabelText("Avatar image file"), [imageFile("huge.png", OVERSIZED_AVATAR_BYTES)]);

		expect(screen.getByRole("alert").textContent).toContain('"huge.png" is larger than');
		expect(screen.getByText("Upload avatar")).toBeDefined();
	});

	it("lists a picked file with a progress bar until its simulated transfer completes (c-file-upload-5)", (): void => {
		vi.useFakeTimers();
		try {
			render(<FileUpload5Example />, { wrapper: UiKitTestProviders });

			pickFiles(screen.getByLabelText("Files"), [imageFile("notes.png")]);

			expect(screen.getByText("notes.png")).toBeDefined();
			expect(screen.getByRole("progressbar", { name: "notes.png progress" })).toBeDefined();

			act((): void => {
				vi.advanceTimersByTime(SIMULATED_TRANSFER_DURATION_MS);
			});

			expect(screen.queryByRole("progressbar", { name: "notes.png progress" })).toBeNull();
			expect(screen.getByText("notes.png")).toBeDefined();
		} finally {
			vi.useRealTimers();
		}
	});

	it("lights the avatar and the cover drop zones while a file is dragged over them (c-file-upload-2, c-file-upload-10)", (): void => {
		const dragged = { dataTransfer: { types: ["Files"], items: [], files: [] } };
		render(
			<>
				<FileUpload2Example />
				<FileUpload10Example />
			</>,
			{ wrapper: UiKitTestProviders },
		);

		const avatar = screen.getByRole("button", { name: "Upload avatar" });
		fireEvent.dragEnter(avatar, dragged);
		expect(avatar.className).toContain("border-primary bg-primary/5");

		// The seeded cover sits in a drop zone of its own; once removed, the empty picker is the drop zone.
		const coverZone = screen.getByRole("button", { name: "Change cover" }).closest<HTMLElement>("[class*='rounded-xl']") ?? document.body;
		fireEvent.dragEnter(coverZone, dragged);
		expect(coverZone.className).toContain("border-dashed border-primary");
		fireEvent.dragLeave(coverZone, dragged);
		fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		const [emptyCover] = screen.getAllByRole("button").filter((button) => button.className.includes("aspect-21/9"));
		if (emptyCover === undefined) {
			throw new Error("no empty cover picker");
		}
		fireEvent.dragEnter(emptyCover, dragged);
		expect(emptyCover.className).toContain("border-primary bg-primary/5");
	});
});
