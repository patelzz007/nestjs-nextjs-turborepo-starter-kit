// @vitest-environment jsdom
// Every file upload example, used to the end: each file input is handed an image, a text file and a file of no known
// type (so the image and the plain-file tiles both draw), then every Retry, View and Remove control on the page is
// pressed. Each example keeps drawing throughout, and the file kinds read as the reader expects.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { fileKindLabel } from "@/components/component-showcase/examples/file-upload/file-upload-shared";
import { FEATURE_EXAMPLES as FILE_UPLOAD_EXAMPLES } from "@/components/component-showcase/generated/examples/file-upload";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

const PREVIEW_URL = "blob:file-upload-sweep-preview";
const OBJECT_URL_METHODS: readonly ["createObjectURL", "revokeObjectURL"] = ["createObjectURL", "revokeObjectURL"];
/**
 * The controls that act on one file already in the list, in the order they are pressed. "Remove all" is left out: it
 * would empty the list before the rest.
 */
const FILE_CONTROL_NAMES: readonly RegExp[] = [/^(?:Retry|View) /u, /^Remove (?!all$)/u];

function createPreviewUrl(): string {
	return PREVIEW_URL;
}

function revokePreviewUrl(): void {
	return;
}

/** One of each kind the examples tell apart: an image, a text file, and a type nothing claims. */
function sampleFiles(): readonly File[] {
	return [
		new File([new Uint8Array(1)], "photo.png", { type: "image/png" }),
		new File(["notes"], "notes.txt", { type: "text/plain" }),
		new File([new Uint8Array(1)], "blob.bin", { type: "application/octet-stream" }),
	];
}

beforeEach((): void => {
	Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createPreviewUrl });
	Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokePreviewUrl });
});

afterEach((): void => {
	cleanup();
	for (const name of OBJECT_URL_METHODS) {
		Reflect.deleteProperty(URL, name);
	}
});

describe("file kinds", (): void => {
	it("names a text file as text and a file of no known type as a plain file", (): void => {
		const [, text, unknown] = sampleFiles();
		if (text === undefined || unknown === undefined) {
			throw new Error("three sample files");
		}

		expect(fileKindLabel(text)).toBe("Text");
		expect(fileKindLabel(unknown)).toBe("File");
	});
});

describe("every file upload example, used", (): void => {
	installJsdomUiShims();

	it.each(FILE_UPLOAD_EXAMPLES.map((example): [string, React.ComponentType] => [example.label, example.component]))(
		"%s takes files and handles each file's controls",
		(_name: string, Example: React.ComponentType): void => {
			const { container } = render(<Example />, { wrapper: UiKitTestProviders });

			for (const input of Array.from(container.querySelectorAll<HTMLInputElement>("input[type=file]"))) {
				act((): void => {
					fireEvent.change(input, { target: { files: sampleFiles() } });
				});
			}
			// Retry and View first: a card's Remove takes its other controls away with it.
			for (const name of FILE_CONTROL_NAMES) {
				for (const control of screen.queryAllByRole("button", { name })) {
					if (control.isConnected && !control.hasAttribute("disabled")) {
						act((): void => {
							fireEvent.click(control);
						});
					}
				}
			}

			expect(container.childElementCount).toBeGreaterThan(0);
		},
	);
});
