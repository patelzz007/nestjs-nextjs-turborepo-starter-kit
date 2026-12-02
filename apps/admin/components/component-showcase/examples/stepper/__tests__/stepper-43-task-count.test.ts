import { describe, expect, it } from "vitest";

import { taskCountOf } from "@/components/component-showcase/examples/stepper/stepper-43";

describe("stepper-43 taskCountOf", () => {
	it("counts the tasks of a 1-based phase", () => {
		expect(taskCountOf(1)).toBe(3);
	});

	it("counts none before the first phase or past the last", () => {
		expect(taskCountOf(0)).toBe(0);
		expect(taskCountOf(99)).toBe(0);
	});
});
