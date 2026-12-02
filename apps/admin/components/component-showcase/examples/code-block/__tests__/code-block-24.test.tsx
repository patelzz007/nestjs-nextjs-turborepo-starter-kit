// @vitest-environment jsdom
// The fix-it code block: only the line carrying the error offers "Fix with AI"; taking it swaps in the patched code
// and clears the diagnostic, and Undo puts the broken code and its fix back.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { CodeBlock24Example } from "@/components/component-showcase/examples/code-block/code-block-24";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

/** Rests the pointer on source line `line`: the block draws its line actions on the line under the pointer. */
function pointAtLine(line: number): void {
	const row = document.querySelector<HTMLElement>(`[data-code-line="${String(line)}"]`);
	act((): void => {
		fireEvent.pointerOver(row ?? document.body);
	});
}

/** The line that carries the error (the reduce without a seed). */
const ERROR_LINE = 3;
/** A line with nothing to fix. */
const CLEAN_LINE = 1;

describe("CodeBlock24Example", (): void => {
	installJsdomUiShims();

	it("offers the fix on the failing line only, applies it, and undoes it", async (): Promise<void> => {
		render(<CodeBlock24Example />, { wrapper: UiKitTestProviders });

		await screen.findByText("Empty array crashes reduce");
		pointAtLine(CLEAN_LINE);
		expect(screen.queryByRole("button", { name: /Fix with AI/u, hidden: true })).toBeNull();

		// A line learns its diagnostic once the highlighter has finished with it.
		const fix = await waitFor((): HTMLElement => {
			pointAtLine(ERROR_LINE);
			return screen.getByRole("button", { name: /Fix with AI/u, hidden: true });
		});
		act((): void => {
			fireEvent.click(fix);
		});
		expect(screen.getByText("Patch applied")).toBeTruthy();
		pointAtLine(ERROR_LINE);
		expect(screen.queryByRole("button", { name: /Fix with AI/u, hidden: true })).toBeNull();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		});
		expect(screen.getByText("Empty array crashes reduce")).toBeTruthy();
		await waitFor((): void => {
			pointAtLine(ERROR_LINE);
			expect(screen.getByRole("button", { name: /Fix with AI/u, hidden: true })).toBeTruthy();
		});
	});
});
