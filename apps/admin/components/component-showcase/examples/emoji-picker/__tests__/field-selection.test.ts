// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { fieldSelection } from "@/components/component-showcase/examples/emoji-picker/field-selection";

function input(type: string, value: string): HTMLInputElement {
	const field = document.createElement("input");
	field.type = type;
	field.value = value;
	return field;
}

describe("fieldSelection", () => {
	it("reads a text field's selection", () => {
		const field = input("text", "Nice work");
		field.setSelectionRange(5, 9);

		expect(fieldSelection(field)).toEqual({ start: 5, end: 9 });
	});

	it("reads a field with no selection of its own as a caret at the end", () => {
		// A number input reports no selection at all.
		expect(fieldSelection(input("number", "42"))).toEqual({ start: 2, end: 2 });
	});
});
