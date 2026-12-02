// @vitest-environment jsdom
// The "reference lines in the chat" example (c-code-block-25): a line's + button adds a file:line chip in line
// order, a chip highlights its line in the code and lets go of it, removing a chip forgets it (and its highlight),
// and the summary counts one line or several.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { CodeBlock25Example } from "../code-block-25";

afterEach((): void => {
	cleanup();
});

function press(element: HTMLElement): void {
	act((): void => {
		fireEvent.click(element);
	});
}

/** The code line `line`: its + button shows while the pointer is over it. */
function codeLine(line: number): HTMLElement {
	const row = document.querySelector<HTMLElement>(`[data-code-line="${String(line)}"]`);
	if (row === null) {
		throw new Error(`no code line ${String(line)}`);
	}
	return row;
}

function referenceLine(line: number): void {
	fireEvent.pointerOver(codeLine(line));
	press(screen.getByRole("button", { name: `Reference line ${String(line)} in the chat` }));
}

describe("referencing code lines in the chat", () => {
	installJsdomUiShims();

	it("references every selected line with one press", () => {
		render(<CodeBlock25Example />, { wrapper: UiKitTestProviders });

		press(codeLine(4));
		act((): void => {
			fireEvent.click(codeLine(6), { shiftKey: true });
		});
		fireEvent.pointerOver(codeLine(5));
		press(screen.getByRole("button", { name: /^Reference \d+ selected lines in the chat$/u }));

		expect(screen.getByText("3 lines in context")).toBeTruthy();
	});

	it("adds chips in line order, highlights one and lets it go, and forgets a removed one", () => {
		render(<CodeBlock25Example />, { wrapper: UiKitTestProviders });
		expect(screen.getByText("No context yet")).toBeTruthy();

		referenceLine(3);
		expect(screen.getByText("1 line in context")).toBeTruthy();
		referenceLine(1);
		referenceLine(3);
		expect(screen.getByText("2 lines in context")).toBeTruthy();
		expect(screen.getAllByRole("button", { name: /^Highlight line/u }).map((chip) => chip.textContent)).toEqual([
			expect.stringContaining(":1"),
			expect.stringContaining(":3"),
		]);

		const highlightThree = screen.getByRole("button", { name: "Highlight line 3 in the code" });
		press(highlightThree);
		expect(highlightThree.getAttribute("aria-pressed")).toBe("true");
		press(screen.getByRole("button", { name: "Highlight line 1 in the code" }));
		press(screen.getByRole("button", { name: "Highlight line 1 in the code" }));
		expect(screen.getByRole("button", { name: "Highlight line 1 in the code" }).getAttribute("aria-pressed")).toBe("false");

		press(screen.getByRole("button", { name: "Highlight line 3 in the code" }));
		press(screen.getByRole("button", { name: "Remove the reference to line 3" }));
		press(screen.getByRole("button", { name: "Remove the reference to line 1" }));
		expect(screen.getByText("No context yet")).toBeTruthy();
	});
});
