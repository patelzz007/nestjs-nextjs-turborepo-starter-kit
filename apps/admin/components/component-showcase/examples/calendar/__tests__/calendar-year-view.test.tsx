// @vitest-environment jsdom
// The year view's shared state is only for the pieces the year-view calendar renders: asked for anywhere else, it
// says so rather than handing back an empty state.
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useYearView } from "@/components/component-showcase/examples/calendar/calendar-year-view";

describe("useYearView", (): void => {
	it("refuses to run outside the year-view calendar", (): void => {
		// React logs the thrown render error; keep the run's output clean.
		vi.spyOn(console, "error").mockImplementation((): void => undefined);

		expect((): void => {
			renderHook(useYearView);
		}).toThrow("useYearView must be used inside the year-view calendar");

		vi.restoreAllMocks();
	});
});
