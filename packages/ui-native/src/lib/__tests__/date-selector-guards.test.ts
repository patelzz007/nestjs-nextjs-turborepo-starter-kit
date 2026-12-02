// The date selector's switches end in an exhaustiveness guard: the types make the default arm unreachable, so only a
// value from outside the types (a newer caller, a corrupt stored value) reaches it. `z.custom` builds one without a
// cast, and each switch must refuse it loudly instead of returning nothing.
import { z } from "zod";

import { formatDateSelectorValue, formatSelectorDay, pickedPeriodIndex, withPeriodPoint, type DateSelectorDayFormat, type DateSelectorValue } from "../date-selector";

const NAMES = { monthsShort: [], quarters: [], halfYears: [] };
const UNKNOWN_PERIOD = z.custom<DateSelectorValue>(() => true).parse({ period: "fortnight", operator: "is" });

describe("date selector exhaustiveness guards", () => {
	it("refuses a period it does not know", () => {
		expect(() => withPeriodPoint(UNKNOWN_PERIOD, { year: 2026, value: 0 })).toThrow("Unhandled date selector period: fortnight");
		expect(() => pickedPeriodIndex(UNKNOWN_PERIOD)).toThrow("Unhandled date selector period: fortnight");
		expect(() => formatDateSelectorValue(UNKNOWN_PERIOD, NAMES)).toThrow("Unhandled date selector period: fortnight");
	});

	it("refuses a day format it does not know", () => {
		expect(() => formatSelectorDay("2026-11-27", z.custom<DateSelectorDayFormat>(() => true).parse("yy/M/d"))).toThrow("Unhandled day format: yy/M/d");
	});
});
