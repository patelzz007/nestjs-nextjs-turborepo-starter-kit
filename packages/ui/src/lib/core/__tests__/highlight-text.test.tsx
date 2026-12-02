// @vitest-environment jsdom
// Marks every match of a query, case-insensitively, with regex characters taken literally; an empty query or empty
// text comes back as the plain text.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { highlightText } from "../highlight-text";

describe("highlightText", () => {
	it("returns the text as it is for an empty query or empty text", () => {
		expect(highlightText("Coffee", "  ", "mark")).toBe("Coffee");
		expect(highlightText("", "co", "mark")).toBe("");
	});

	it("marks each match, keeps the text between, and reads regex characters literally", () => {
		const { container } = render(<p>{highlightText("a.b and A.B end", "a.b", "hit")}</p>);
		expect(Array.from(container.querySelectorAll("mark.hit"), (mark: Element): string => mark.textContent)).toEqual(["a.b", "A.B"]);
		expect(container.textContent).toBe("a.b and A.B end");
	});
});
