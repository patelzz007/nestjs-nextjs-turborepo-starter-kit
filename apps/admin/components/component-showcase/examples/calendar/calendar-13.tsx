"use client";

import { Calendar } from "@workspace/ui/components/calendar";
import { Card, CardContent } from "@workspace/ui/components/card";
import { startOfToday } from "date-fns";
import type * as React from "react";
import { useState } from "react";

import { useYearViewCalendar, YEAR_VIEW_COMPONENTS, YearViewContext, yearViewClassNames } from "./calendar-year-view";

/** The caption on the left, inset to line up with the day grid. */
const YEAR_VIEW_CLASS_NAMES = yearViewClassNames("ms-2.5 justify-start");

// The caption is a label (not the kit's month / year dropdowns) so the custom
// caption button that opens the year view is what react-day-picker renders.
export function Calendar13Example(): React.JSX.Element {
	const [today] = useState<Date>(startOfToday);
	const [date, setDate] = useState<Date | undefined>(today);
	const { yearView, month, setMonth, startDate, endDate } = useYearViewCalendar(today);

	return (
		<YearViewContext.Provider value={yearView}>
			<Card className="p-0">
				<CardContent className="p-0">
					<Calendar
						captionLayout="label"
						classNames={YEAR_VIEW_CLASS_NAMES}
						components={YEAR_VIEW_COMPONENTS}
						endMonth={endDate}
						mode="single"
						month={month}
						onMonthChange={setMonth}
						onSelect={setDate}
						selected={date}
						startMonth={startDate}
					/>
				</CardContent>
			</Card>
		</YearViewContext.Provider>
	);
}
