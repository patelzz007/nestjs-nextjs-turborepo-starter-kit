// @vitest-environment jsdom
// The image galleries' tiles for a file with no image preview, which each draws as a plain mark instead of a broken
// image; and the sortable gallery, whose images reorder from the keyboard and say so.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Sortable } from "@workspace/ui/components/sortable";
import { Toaster } from "@workspace/ui/components/toast";
import type { FileWithPreview } from "@workspace/ui/hooks/use-file-upload";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FileThumbnail } from "@/components/component-showcase/examples/file-upload/file-upload-3";
import { GalleryTile } from "@/components/component-showcase/examples/file-upload/file-upload-4";
import { ProductTile } from "@/components/component-showcase/examples/file-upload/file-upload-7";
import { FileUpload8Example, SortableTile } from "@/components/component-showcase/examples/file-upload/file-upload-8";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** A picked file that never got a preview. */
const NO_PREVIEW: FileWithPreview = { id: "scan", file: new File([new Uint8Array(1)], "scan.tiff", { type: "image/tiff" }) };
/** Each gallery tile laid side by side in jsdom, so the keyboard sensor can step from one to the next. */
const TILE_PX = 100;

function ignoreFile(): void {
	return;
}

function ignoreOrder(): void {
	return;
}

function tileIdOf(fileId: string): string {
	return fileId;
}

/** Lays the sortable tiles out in one row, `TILE_PX` apart (jsdom lays nothing out). */
function stubTileLayout(): void {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: HTMLElement): DOMRect {
		const item = this.closest<HTMLElement>("[data-slot=sortable-item]");
		const items = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=sortable-item]"));
		return new DOMRect(item === null ? 0 : items.indexOf(item) * TILE_PX, 0, TILE_PX, TILE_PX);
	});
}

/** The keyboard sensor attaches its key listeners on the next task. */
async function flushTasks(): Promise<void> {
	await act(async (): Promise<void> => {
		await new Promise<void>((resolve): void => {
			setTimeout(resolve, 0);
		});
	});
}

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("gallery tiles for a file without a preview", (): void => {
	installJsdomUiShims();

	it("draws a plain mark in place of the image in every gallery", (): void => {
		const { container } = render(
			<>
				<FileThumbnail fileItem={NO_PREVIEW} />
				<GalleryTile fileItem={NO_PREVIEW} onView={ignoreFile} onRemove={ignoreFile} />
				<ProductTile fileItem={NO_PREVIEW} onRemove={ignoreFile} />
				<Sortable value={[NO_PREVIEW.id]} onValueChange={ignoreOrder} getItemValue={tileIdOf}>
					<SortableTile fileItem={NO_PREVIEW} onRemove={ignoreFile} />
				</Sortable>
			</>,
			{ wrapper: UiKitTestProviders },
		);

		expect(container.querySelector("img")).toBeNull();
		// Nothing to enlarge without a preview, so the gallery offers no View.
		expect(screen.queryByRole("button", { name: "View scan.tiff" })).toBeNull();
		expect(screen.getAllByRole("button", { name: "Remove scan.tiff" }).length).toBeGreaterThan(0);
	});
});

describe("FileUpload8Example reordering", (): void => {
	installJsdomUiShims();

	it("moves an image along from the keyboard and confirms the new order", async (): Promise<void> => {
		render(
			<>
				<FileUpload8Example />
				<Toaster />
			</>,
			{ wrapper: UiKitTestProviders },
		);
		stubTileLayout();
		const [handle] = screen.getAllByLabelText(/^Reorder /u);
		if (handle === undefined) {
			throw new Error("the gallery has a reorder handle");
		}

		handle.focus();
		fireEvent.keyDown(handle, { code: "Space", key: " " });
		await flushTasks();
		fireEvent.keyDown(document, { code: "ArrowRight", key: "ArrowRight" });
		await flushTasks();
		fireEvent.keyDown(document, { code: "Space", key: " " });
		await flushTasks();

		expect(await screen.findByText("Images reordered")).toBeTruthy();
	});
});
