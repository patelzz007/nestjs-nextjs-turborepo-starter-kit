import { describe, expect, it } from "vitest";

import { rangeLabel as rangeLabel25 } from "@/components/component-showcase/examples/calendar/calendar-25";
import { rangeLabel as rangeLabel29 } from "@/components/component-showcase/examples/calendar/calendar-29";

const START = new Date("2026-03-04T00:00:00");
const END = new Date("2026-03-09T00:00:00");

describe.each([
	{ name: "calendar-25", rangeLabel: rangeLabel25 },
	{ name: "calendar-29", rangeLabel: rangeLabel29 },
])("$name trigger text", ({ rangeLabel }): void => {
	it("prompts for a range while nothing is picked", (): void => {
		expect(rangeLabel(undefined)).toBe("Pick a date range");
		expect(rangeLabel({ from: undefined })).toBe("Pick a date range");
	});

	it("shows the start alone while the end is still being picked", (): void => {
		expect(rangeLabel({ from: START })).toBe("Mar 04, 2026");
	});

	it("shows both ends once the range is complete", (): void => {
		expect(rangeLabel({ from: START, to: END })).toBe("Mar 04, 2026 - Mar 09, 2026");
	});
});
