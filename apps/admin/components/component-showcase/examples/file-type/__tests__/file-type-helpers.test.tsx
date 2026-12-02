// @vitest-environment jsdom
// The file type examples' helpers and the resolver playground: sizes in KB, MB and binary units, folders sorted
// ahead of files, and an unknown extension explained as a neutral page.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { compareByName, formatBytes } from "../file-type-6";
import { formatSize } from "../file-type-8";
import { FileType9Example } from "../file-type-9";

/** A row of the file browser, as the sort compares it. */
type SortedItem = Parameters<typeof compareByName>[0];

afterEach((): void => {
	cleanup();
});

describe("file type size and sort helpers", () => {
	it("prints a size under a megabyte in KB and above it in MB", () => {
		expect(formatSize(640_000)).toBe("640 KB");
		expect(formatSize(2_500_000)).toBe("2.5 MB");
	});

	it("prints bytes in the largest binary unit that fits", () => {
		expect(formatBytes(512)).toMatch(/^512 B$/u);
		expect(formatBytes(2048)).toMatch(/^2 KB$/u);
	});

	it("puts folders ahead of files, then sorts by name with numbers in order", () => {
		const folder: SortedItem = { id: "f", name: "Zeta", kind: "folder", items: 1, modifiedAtEpochMs: 0, owner: "Ada" };
		const episode2: SortedItem = { id: "e2", name: "episode 2.mp4", kind: "file", size: 1, modifiedAtEpochMs: 0, owner: "Ada" };
		const episode12: SortedItem = { id: "e12", name: "episode 12.mp4", kind: "file", size: 1, modifiedAtEpochMs: 0, owner: "Ada" };

		expect(compareByName(folder, episode2)).toBeLessThan(0);
		expect(compareByName(episode2, folder)).toBeGreaterThan(0);
		expect(compareByName(episode2, episode12)).toBeLessThan(0);
	});
});

describe("FileType9Example", () => {
	installJsdomUiShims();

	it("explains an unknown extension as a neutral page with its label", () => {
		render(<FileType9Example />, { wrapper: UiKitTestProviders });

		fireEvent.change(screen.getByPlaceholderText("invoice.docx or image/png"), { target: { value: "notes.zzq" } });

		expect(screen.getByText("Unknown extension, so it shows a neutral page with its label.")).toBeTruthy();
	});
});
