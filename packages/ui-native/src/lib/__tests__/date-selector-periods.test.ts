import {
	formatDateSelectorValue,
	formatSelectorDay,
	parseDateSelectorInput,
	pickedPeriodIndex,
	withPeriodPoint,
	type DateSelectorValue,
	type ParseDateSelectorInputOptions,
} from "../date-selector";

const NAMES = {
	monthsShort: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
	quarters: ["Q1", "Q2", "Q3", "Q4"],
	halfYears: ["H1", "H2"],
};

describe("every period's single pick", () => {
	it("stores the picked quarter, half-year, or the year alone for a day or year value", () => {
		const point = { year: 2026, value: 1 };
		expect(withPeriodPoint({ period: "quarter", operator: "is" }, point)).toStrictEqual({ period: "quarter", operator: "is", year: 2026, quarter: 1 });
		expect(withPeriodPoint({ period: "half-year", operator: "is" }, point)).toStrictEqual({ period: "half-year", operator: "is", year: 2026, halfYear: 1 });
		expect(withPeriodPoint({ period: "day", operator: "is" }, point)).toStrictEqual({ period: "day", operator: "is", year: 2026 });
	});

	it("reads the picked quarter and half-year, and a day value's year as its only period", () => {
		expect(pickedPeriodIndex({ period: "quarter", operator: "is", quarter: 3 })).toBe(3);
		expect(pickedPeriodIndex({ period: "half-year", operator: "is", halfYear: 1 })).toBe(1);
		expect(pickedPeriodIndex({ period: "day", operator: "is", year: 2026 })).toBe(0);
		expect(pickedPeriodIndex({ period: "day", operator: "is" })).toBeUndefined();
	});
});

describe("the text of a value", () => {
	it("writes a day in each format", () => {
		expect(formatSelectorDay("2026-11-05", "MM/dd/yyyy")).toBe("11/05/2026");
		expect(formatSelectorDay("2026-11-05", "dd.MM.yyyy")).toBe("05.11.2026");
		expect(formatSelectorDay("2026-11-05", "yyyy-MM-dd")).toBe("2026-11-05");
	});

	it("writes a picked half-year, a half-year range, and nothing for an unknown period name", () => {
		const half: DateSelectorValue = { period: "half-year", operator: "is", year: 2026, halfYear: 1 };
		expect(formatDateSelectorValue(half, NAMES)).toBe("H2 2026");
		expect(formatDateSelectorValue({ period: "half-year", operator: "is", rangeStart: { year: 2025, value: 0 }, rangeEnd: { year: 2026, value: 1 } }, NAMES)).toBe(
			"H1 2025 – H2 2026",
		);
		expect(formatDateSelectorValue({ period: "quarter", operator: "is", year: 2026, quarter: 9 }, NAMES)).toBe(" 2026");
	});
});

describe("typed input", () => {
	it("ignores a quarter in a year it cannot read, and reads a day in a later format", () => {
		const options: ParseDateSelectorInputOptions = { operator: "is", dayFormats: ["dd/MM/yyyy", "yyyy-MM-dd"], today: "2026-11-15" };
		expect(parseDateSelectorInput("Q2 0001", options)).toBeNull();
		expect(parseDateSelectorInput("2026-02-28", options)).toStrictEqual({ period: "day", operator: "is", startDate: "2026-02-28" });
	});
});
