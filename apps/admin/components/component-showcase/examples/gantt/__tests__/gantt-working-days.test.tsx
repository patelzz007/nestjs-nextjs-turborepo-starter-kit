// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { toZoned } from "@workspace/ui/components/gantt/gantt-lib";
import { addWorkdays, countWorkdays, Gantt8Example, nextWorkday, OFF_DAYS, shiftDays, workingDaysMove } from "@/components/component-showcase/examples/gantt/gantt-8";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

/** Wednesday 17 June 2026 at midnight in the example's zone; the holiday is Friday the 19th. */
const WEDNESDAY = shiftDays(new Date("2026-06-17T12:00:00-04:00"), 0);

function dayOfMonth(day: Date): number {
	return toZoned(day, "America/New_York").getDate();
}

describe("the working-days example", () => {
	installJsdomUiShims();

	it("counts working days, skipping the weekend and the Friday holiday", () => {
		// Wednesday to the next Wednesday: Wed, Thu, (Fri holiday), (Sat), (Sun), Mon, Tue.
		expect(countWorkdays(WEDNESDAY, shiftDays(WEDNESDAY, 7), OFF_DAYS)).toBe(4);
	});

	it("ends a span after its working days, and moves an off-day start to the next working day", () => {
		expect(dayOfMonth(addWorkdays(WEDNESDAY, 4, OFF_DAYS))).toBe(24);
		expect(dayOfMonth(nextWorkday(shiftDays(WEDNESDAY, 2), OFF_DAYS))).toBe(22);
		expect(nextWorkday(WEDNESDAY, OFF_DAYS).getTime()).toBe(WEDNESDAY.getTime());
	});

	it("re-dates a dragged bar onto working days and says so, but leaves a milestone or a keyboard move alone", () => {
		const bar = { id: "bar-a", title: "Review", start: WEDNESDAY, end: shiftDays(WEDNESDAY, 1) };
		const drop = { event: bar, occurrence: null, start: shiftDays(WEDNESDAY, 2), end: shiftDays(WEDNESDAY, 3), allDay: true };

		const oneDay = workingDaysMove({ ...drop, source: "drag" });
		expect(oneDay?.message).toMatch(/^Review: .+, 1 working day$/u);
		expect(oneDay === undefined ? null : dayOfMonth(oneDay.start)).toBe(22);

		const longer = workingDaysMove({ ...drop, event: { ...bar, end: shiftDays(WEDNESDAY, 7) }, source: "drag" });
		expect(longer?.message).toMatch(/4 working days$/u);

		expect(workingDaysMove({ ...drop, event: { ...bar, end: WEDNESDAY }, source: "drag" })).toBeUndefined();
		expect(workingDaysMove({ ...drop, source: "keyboard" })).toBeUndefined();
	});

	it("explains the rule before anything moves", () => {
		render(<Gantt8Example />, { wrapper: UiKitTestProviders });
		expect(screen.getByRole("status").textContent).toBe("Drop a bar on a weekend or the holiday: it starts on the next working day.");
	});
});
