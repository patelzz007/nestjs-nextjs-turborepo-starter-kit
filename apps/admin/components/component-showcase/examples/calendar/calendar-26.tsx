"use client";

import { Button } from "@workspace/ui/components/button";
import { Calendar } from "@workspace/ui/components/calendar";
import { Card, CardContent } from "@workspace/ui/components/card";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/core/utils";
import { format, startOfToday } from "date-fns";
import { CalendarIcon } from "lucide-react";
import type * as React from "react";
import { useState } from "react";

import { useYearViewCalendar, YEAR_VIEW_COMPONENTS, YearViewContext, yearViewClassNames } from "./calendar-year-view";

/** The caption on the left. */
const YEAR_VIEW_CLASS_NAMES = yearViewClassNames("justify-start");

const TRIGGER_BUTTON = <Button className="group/pick-date w-60 justify-between" variant="outline" />;

// The caption is a label (not the kit's month / year dropdowns) so the custom
// caption button that opens the year view is what react-day-picker renders.
export function Calendar26Example(): React.JSX.Element {
	const [today] = useState<Date>(startOfToday);
	const [date, setDate] = useState<Date | undefined>(today);
	const { yearView, month, setMonth, startDate, endDate } = useYearViewCalendar(today);

	return (
		<Popover>
			<PopoverTrigger render={TRIGGER_BUTTON}>
				<span className={cn("truncate", date === undefined && "text-muted-foreground")}>{date === undefined ? "Pick a date" : format(date, "LLL dd, y")}</span>
				<CalendarIcon aria-hidden="true" className="shrink-0 text-muted-foreground/80 transition-colors group-hover:text-foreground" />
			</PopoverTrigger>
			<PopoverContent align="start" className="w-auto p-0">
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
			</PopoverContent>
		</Popover>
	);
}
