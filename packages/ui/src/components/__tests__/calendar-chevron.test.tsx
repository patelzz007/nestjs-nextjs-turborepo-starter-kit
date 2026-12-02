// @vitest-environment jsdom
// The calendar's chevrons, each way they point. The sideways ones flip in a right-to-left page; up and down do not.
// A chevron DayPicker draws without saying which way points down, as DayPicker's own does.
import { cleanup, render } from "@testing-library/react";
import type * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { CalendarChevron } from "../calendar";

afterEach((): void => {
	cleanup();
});

function drawn(props: React.ComponentProps<typeof CalendarChevron>): SVGElement {
	const { container } = render(<CalendarChevron className="text-primary" {...props} />);
	const icon = container.querySelector("svg");
	if (icon === null) {
		throw new Error("The chevron drew no icon");
	}
	return icon;
}

describe("CalendarChevron", () => {
	it("points each way, flipping only the sideways ones in a right-to-left page", (): void => {
		expect(drawn({ orientation: "left" }).getAttribute("class")).toContain("lucide-chevron-left");
		expect(drawn({ orientation: "left" }).getAttribute("class")).toContain("rtl:rotate-180");
		expect(drawn({ orientation: "right" }).getAttribute("class")).toContain("lucide-chevron-right");
		expect(drawn({ orientation: "up" }).getAttribute("class")).toContain("lucide-chevron-up");
		expect(drawn({ orientation: "up" }).getAttribute("class")).not.toContain("rtl:rotate-180");
		expect(drawn({ orientation: "down" }).getAttribute("class")).toContain("lucide-chevron-down");
	});

	it("points down when no way is given, keeping the caller's class", (): void => {
		const icon = drawn({});

		expect(icon.getAttribute("class")).toContain("lucide-chevron-down");
		expect(icon.getAttribute("class")).toContain("text-primary");
	});
});
