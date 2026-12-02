// @vitest-environment jsdom
// Reading a data attribute an element is known to carry: its value, or an error naming the missing attribute.
import { describe, expect, it } from "vitest";

import { requireDataAttribute } from "../data-attribute";

describe("requireDataAttribute", () => {
	it("reads the attribute, and throws when the element does not carry it", (): void => {
		const element = document.createElement("button");
		element.dataset.url = "/settings";

		expect(requireDataAttribute(element, "url")).toBe("/settings");
		expect((): string => requireDataAttribute(element, "section")).toThrow("The element has no data-section attribute");
	});
});
