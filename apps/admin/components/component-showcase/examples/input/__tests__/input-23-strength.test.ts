import { describe, expect, it } from "vitest";

import { strengthColor } from "@/components/component-showcase/examples/input/input-23";

describe("input-23 strengthColor", () => {
	it("colours each score on the scale", () => {
		expect(strengthColor(0)).toBe("bg-border");
		expect(strengthColor(1)).toBe("bg-destructive");
		expect(strengthColor(4)).toBe("bg-success");
	});

	it("keeps the strongest colour for a score past the scale", () => {
		expect(strengthColor(9)).toBe("bg-success");
	});
});
