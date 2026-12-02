// @vitest-environment jsdom
// Restoring a stranded focus: focus left on the page goes to the node, focus held elsewhere stays, and a node that is
// gone does nothing.
import { afterEach, describe, expect, it } from "vitest";

import { restoreStrandedFocus } from "../restore-stranded-focus";

function button(name: string): HTMLButtonElement {
	const element = document.createElement("button");
	element.textContent = name;
	document.body.append(element);
	return element;
}

afterEach((): void => {
	document.body.replaceChildren();
});

describe("restoreStrandedFocus", () => {
	it("focuses the node when focus is on the page itself", (): void => {
		const trigger = button("Trigger");

		restoreStrandedFocus(trigger);

		expect(document.activeElement).toBe(trigger);
	});

	it("leaves focus held elsewhere where it is", (): void => {
		const trigger = button("Trigger");
		const other = button("Other");
		other.focus();

		restoreStrandedFocus(trigger);

		expect(document.activeElement).toBe(other);
	});

	it("does nothing for a node that is gone", (): void => {
		restoreStrandedFocus(null);

		expect(document.activeElement).toBe(document.body);
	});
});
