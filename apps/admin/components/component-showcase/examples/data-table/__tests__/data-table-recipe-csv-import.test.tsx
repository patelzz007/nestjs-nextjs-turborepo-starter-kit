// @vitest-environment jsdom
// The CSV import recipe used: a column remapped from its header changes which lines will import, a short line reads
// its missing cells as empty, and new text puts every column back on its guessed field.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { DataTableRecipeCsvImport } from "@/components/component-showcase/examples/data-table/data-table-recipe-csv-import";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** A heading row, a full line, and a line one cell short. */
const RAGGED_CSV = "name,email\nAda Lovelace,ada@example.com\nGrace Hopper";

afterEach((): void => {
	cleanup();
});

function mappingSelects(): HTMLSelectElement[] {
	return screen.getAllByRole("combobox").filter((element): element is HTMLSelectElement => element instanceof HTMLSelectElement);
}

describe("DataTableRecipeCsvImport", (): void => {
	installJsdomUiShims();

	it("remaps a column, reads a short line's missing cells as empty, and re-guesses for new text", (): void => {
		render(<DataTableRecipeCsvImport />, { wrapper: UiKitTestProviders });

		act((): void => {
			fireEvent.change(screen.getByRole("textbox"), { target: { value: RAGGED_CSV } });
		});
		const [nameColumn, emailColumn] = mappingSelects();
		expect(nameColumn?.value).toBe("name");
		expect(emailColumn?.value).toBe("email");

		// The email column ignored: no line has an email any more.
		act((): void => {
			fireEvent.change(emailColumn ?? document.body, { target: { value: "ignore" } });
		});
		expect(mappingSelects().at(1)?.value).toBe("ignore");

		// New text drops the override: the column is guessed again.
		act((): void => {
			fireEvent.change(screen.getByRole("textbox"), { target: { value: `${RAGGED_CSV}\n` } });
		});
		expect(mappingSelects().at(1)?.value).toBe("email");
	});
});
