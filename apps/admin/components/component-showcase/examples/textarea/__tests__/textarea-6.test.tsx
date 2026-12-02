// @vitest-environment jsdom
// The bio field with a live count: the count turns to a warning near the limit and to an error at it, and text past
// the limit is not taken.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Textarea6Example } from "../textarea-6";

/** The example's own limit and warning distance. */
const MAX_CHARS = 280;
const NEAR_LIMIT_REMAINING = 20;

afterEach((): void => {
	cleanup();
});

function count(): HTMLElement {
	return screen.getByText(new RegExp(`/${String(MAX_CHARS)}$`, "u"));
}

describe("Textarea6Example", () => {
	it("warns near the limit, marks the limit, and refuses text past it", () => {
		render(<Textarea6Example />);
		const field = screen.getByRole("textbox", { name: "Bio" });
		expect(count().className).toContain("text-muted-foreground");

		fireEvent.change(field, { target: { value: "a".repeat(MAX_CHARS - NEAR_LIMIT_REMAINING) } });
		expect(count().className).toContain("text-warning");

		fireEvent.change(field, { target: { value: "a".repeat(MAX_CHARS) } });
		expect(count().className).toContain("text-destructive");

		fireEvent.change(field, { target: { value: "a".repeat(MAX_CHARS + 1) } });
		expect(count().textContent).toBe(`${String(MAX_CHARS)}/${String(MAX_CHARS)}`);
	});
});
