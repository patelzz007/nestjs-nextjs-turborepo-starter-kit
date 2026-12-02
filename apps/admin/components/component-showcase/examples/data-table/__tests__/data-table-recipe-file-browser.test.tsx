// @vitest-environment jsdom
// The file-browser recipe: a folder row opens the folder, a file row opens nothing, and each crumb walks back up to
// its own depth.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { DataTableRecipeFileBrowser } from "@/components/component-showcase/examples/data-table/data-table-recipe-file-browser";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

function openRow(name: string): void {
	const row = screen.getByText(name).closest("tr");
	act((): void => {
		fireEvent.click(row ?? document.body);
	});
}

function crumb(name: string): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name }));
	});
}

describe("DataTableRecipeFileBrowser", (): void => {
	installJsdomUiShims();

	it("opens folders from their rows and walks back up through the crumbs", (): void => {
		render(<DataTableRecipeFileBrowser />, { wrapper: UiKitTestProviders });

		openRow("README.md");
		expect(screen.getByText("README.md")).toBeTruthy();

		openRow("Contracts");
		expect(screen.getByText("Acme master agreement.pdf")).toBeTruthy();
		openRow("2025");
		expect(screen.getByText("This folder is empty")).toBeTruthy();

		crumb("Contracts");
		expect(screen.getByText("Acme master agreement.pdf")).toBeTruthy();
		crumb("Files");
		expect(screen.getByText("README.md")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Files" })).toBeNull();
	});
});
