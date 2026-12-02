// @vitest-environment jsdom
// The date selector's state, through its hook. A day picked before a range's start becomes the start, the old start
// the end. Picking a period or a year outside a range replaces the value; inside a range the first pick starts it and
// the second ends it. A day or year period keeps only the year. A preset operator cannot be changed, and a default
// period the allowed types leave out falls back to the first allowed one.
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useDateSelector, type UseDateSelectorOptions } from "../date-selector";
import type { DateSelectorValue } from "@workspace/ui/lib/date-selector/value";

function renderSelector(options: UseDateSelectorOptions): ReturnType<typeof renderHook<ReturnType<typeof useDateSelector>, UseDateSelectorOptions>> {
	return renderHook((props: UseDateSelectorOptions) => useDateSelector(props), { initialProps: options });
}

describe("useDateSelector", () => {
	it("swaps a day picked before a range's start into the start", (): void => {
		const onChange = vi.fn<(value: DateSelectorValue) => void>();
		const { result } = renderSelector({ defaultValue: { period: "day", operator: "between" }, allowRange: true, onChange });
		act((): void => {
			result.current.handleDayClick(new Date(2026, 2, 10));
		});
		act((): void => {
			result.current.handleDayClick(new Date(2026, 2, 5));
		});
		expect(result.current.selectedDate).toEqual(new Date(2026, 2, 5));
		expect(result.current.selectedEndDate).toEqual(new Date(2026, 2, 10));
	});

	it("builds a period range in two picks, and a year range the same way", (): void => {
		const { result } = renderSelector({ defaultValue: { period: "quarter", operator: "between" }, allowRange: true, baseYear: 2026 });
		act((): void => {
			result.current.handlePeriodSelect(2026, 1);
		});
		act((): void => {
			result.current.handlePeriodSelect(2026, 3);
		});
		expect(result.current.rangeStart).toEqual({ year: 2026, value: 1 });
		expect(result.current.rangeEnd).toEqual({ year: 2026, value: 3 });

		act((): void => {
			result.current.setPeriodType("year");
		});
		act((): void => {
			result.current.handleYearSelect(2025);
		});
		act((): void => {
			result.current.handleYearSelect(2027);
		});
		expect(result.current.rangeStart?.year).toBe(2025);
		expect(result.current.rangeEnd?.year).toBe(2027);
	});

	it("keeps only the year for a day or year period outside a range", (): void => {
		const { result } = renderSelector({ defaultValue: { period: "year", operator: "is" }, baseYear: 2026 });
		act((): void => {
			result.current.handlePeriodSelect(2024, 0);
		});
		expect(result.current.selectedYear).toBe(2024);
		act((): void => {
			result.current.handleYearSelect(2023);
		});
		expect(result.current.selectedYear).toBe(2023);
	});

	it("keeps a preset operator, and falls back to the first allowed period", (): void => {
		const { result } = renderSelector({ presetMode: "before", periodTypes: ["month", "year"], defaultPeriodType: "day" });
		expect(result.current.periodType).toBe("month");
		act((): void => {
			result.current.setFilterType("after");
		});
		expect(result.current.filterType).toBe("before");
	});
});
