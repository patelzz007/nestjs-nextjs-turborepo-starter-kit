import { describe, expect, it } from "vitest";

import { DIAGRAM_COLOR_TOKENS } from "../diagram";
import { ColorTokenNameSchema } from "../schema";

describe("DIAGRAM_COLOR_TOKENS", () => {
	it("fills every Pele variable from a real colour token", () => {
		for (const [variable, token] of Object.entries(DIAGRAM_COLOR_TOKENS)) {
			expect(variable).toMatch(/^--pele-[a-z0-9-]+$/u);
			expect(ColorTokenNameSchema.safeParse(token).success, `${variable} → ${token}`).toBe(true);
		}
	});

	it("leaves Pele's text-on-fill colours at their defaults", () => {
		expect(Object.keys(DIAGRAM_COLOR_TOKENS)).not.toContain("--pele-fg-on-light");
		expect(Object.keys(DIAGRAM_COLOR_TOKENS)).not.toContain("--pele-fg-on-dark");
	});
});
