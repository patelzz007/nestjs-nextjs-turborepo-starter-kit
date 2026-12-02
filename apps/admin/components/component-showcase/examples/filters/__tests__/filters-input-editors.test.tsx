// @vitest-environment jsdom
// The input-group editors example (c-filters-9): Escape in any of its seeded editors (the spend range, the access
// code, the domain) closes the editor and keeps the chip as it was.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Filters9Example } from "../filters-9";

afterEach((): void => {
	cleanup();
});

/** The chip whose group name starts with `field`. */
function chip(field: string): HTMLElement {
	return screen.getByRole("group", { name: new RegExp(`^${field}`, "u") });
}

/** The value segment of `field`'s chip. */
function valueButton(field: string): HTMLElement {
	const button = chip(field).querySelector<HTMLElement>('[data-segment="value"]');
	if (button === null) {
		throw new Error(`no value segment on ${field}`);
	}
	return button;
}

/** The open editor's first text field. */
function editorField(): HTMLElement {
	const [field] = within(screen.getByRole("dialog")).getAllByRole("textbox");
	if (field === undefined) {
		throw new Error("the editor has no field");
	}
	return field;
}

/** Adds a `field` rule with the condition named `condition` from the chip row's picker. */
function addRule(field: string, condition: string | RegExp): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: /Add filter/u }));
	});
	act((): void => {
		fireEvent.click(screen.getByRole("option", { name: field }));
	});
	act((): void => {
		fireEvent.click(screen.getByRole("option", { name: condition }));
	});
}

/** Opens `field`'s editor, presses Escape in it, and returns the chip's value before and after. */
function escapeFrom(field: string): readonly [string, string] {
	const before = valueButton(field).textContent;
	act((): void => {
		fireEvent.click(valueButton(field));
	});
	act((): void => {
		fireEvent.keyDown(editorField(), { key: "Escape" });
	});
	return [before, valueButton(field).textContent];
}

describe("the input-group filter editors", () => {
	installJsdomUiShims();

	it.each(["Monthly spend", "Access code", "Domain"])("Escape in the %s editor keeps the chip as it was", (field: string) => {
		render(<Filters9Example />, { wrapper: UiKitTestProviders });

		const [before, after] = escapeFrom(field);

		expect(after).toBe(before);
		expect(valueButton(field).getAttribute("aria-expanded")).toBe("false");
	});

	it("commits a valid domain from Enter, lower-cased", () => {
		render(<Filters9Example />, { wrapper: UiKitTestProviders });

		act((): void => {
			fireEvent.click(valueButton("Domain"));
		});
		act((): void => {
			fireEvent.change(editorField(), { target: { value: " Acme.IO " } });
		});
		act((): void => {
			fireEvent.keyDown(editorField(), { key: "Enter" });
		});

		expect(valueButton("Domain").textContent).toBe("acme.io");
	});

	it.each([
		["renewal\nupsell\nchurn", "renewal+2"],
		["renewal", "renewal"],
	])("names the first pasted keyword and counts the rest on the chip (%j)", (pasted: string, shown: string) => {
		render(<Filters9Example />, { wrapper: UiKitTestProviders });

		addRule("Keywords", "has any of");
		act((): void => {
			fireEvent.click(valueButton("Keywords"));
		});
		act((): void => {
			fireEvent.change(screen.getByRole("textbox", { name: /Keywords/u }), { target: { value: pasted } });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Apply" }));
		});

		expect(valueButton("Keywords").textContent).toBe(shown);
	});

	it("opens a spend range with both bounds empty, ready for typing", () => {
		render(<Filters9Example />, { wrapper: UiKitTestProviders });

		addRule("Monthly spend", /^is between/u);
		// The seeded spend chip comes first; the new range is the last one.
		const added = screen
			.getAllByRole("group", { name: /^Monthly spend/u })
			.at(-1)
			?.querySelector<HTMLElement>('[data-segment="value"]');
		if (added === null || added === undefined) {
			throw new Error("the new spend chip has a value segment");
		}
		act((): void => {
			fireEvent.click(added);
		});

		const editor = screen.getAllByRole("dialog").at(-1);
		if (editor === undefined) {
			throw new Error("the spend editor is open");
		}
		const fields = within(editor).getAllByRole("textbox");
		expect(fields.length).toBeGreaterThan(1);
		for (const field of fields) {
			expect(field).toHaveProperty("value", "");
		}
	});
});
