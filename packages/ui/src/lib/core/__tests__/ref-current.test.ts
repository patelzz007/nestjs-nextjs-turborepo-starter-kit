// @vitest-environment jsdom
// Reading what a ref holds while its owner is mounted: the value, or an error naming what is missing.
import { describe, expect, it } from "vitest";

import { requireCurrent } from "../ref-current";

describe("requireCurrent", () => {
	it("returns the mounted element or API, and throws when the ref is empty", (): void => {
		const field = document.createElement("input");
		const api = { getEvents: (): readonly string[] => [] };

		expect(requireCurrent({ current: field }, "message field")).toBe(field);
		expect(requireCurrent({ current: api }, "gantt API")).toBe(api);
		expect((): HTMLInputElement => requireCurrent<HTMLInputElement>({ current: null }, "message field")).toThrow("The message field is not mounted");
	});
});
