// The hooks every event calendar part and consumer reads (plan F-09: split from event-calendar.tsx).
//
// **Design:** Interface Segregation — each hook is a narrow view of the calendar context (the view, navigation,
// selection, interactions, one day, one week, the view settings), so a part depends only on what it reads.

import * as React from "react";

import {
	EMPTY_BUCKET,
	EMPTY_WEEK_BARS,
	EventCalendarClockContext,
	EventCalendarContext,
	EventCalendarDragContext,
	EventCalendarDraggingKeyContext,
	EventCalendarViewConfigContext,
	EventCalendarViewContext,
	type EventCalendarApi,
	type EventCalendarContextValue,
	type EventCalendarDragContextValue,
	type EventCalendarSetViewOptions,
	type EventCalendarSettings,
	type EventCalendarViewConfig,
	type EventCalendarViewContextValue,
} from "./event-calendar-contract";
import { getViewName } from "./event-calendar-i18n";
import { addZonedDays, eventsOverlap, getDayKey, toZoned, weekBarLaneCount, zonedStartOfDay, type EventCalendarDayBucket } from "./event-calendar-lib";
import type {
	CalendarView,
	EventCalendarDateRange,
	EventCalendarInteractions,
	EventCalendarOccurrence,
	EventCalendarSelection,
	EventCalendarViewSettings,
	EventCalendarWeekBar,
} from "./event-calendar-types";

const DAYS_IN_ROW = 7;

/** The calendar context; throws outside `<EventCalendar>`. */
export function useEventCalendar(): EventCalendarContextValue {
	const context = React.useContext(EventCalendarContext);
	if (context === null) {
		throw new Error("useEventCalendar must be used within <EventCalendar>");
	}
	return context;
}

/** Resolved settings incl. merged copy. */
export function useEventCalendarSettings(): EventCalendarSettings {
	return useEventCalendar().settings;
}

/** Root-level display props + render overrides, for view components. */
export function useEventCalendarViewConfig(): EventCalendarViewConfig {
	return React.useContext(EventCalendarViewConfigContext);
}

/** The live drag / drag-create proposal (display state). */
export function useEventCalendarDrag(): EventCalendarDragContextValue {
	return React.useContext(EventCalendarDragContext);
}

/** Key of the occurrence a gesture is dragging, or null. */
export function useEventCalendarDraggingKey(): string | null {
	return React.useContext(EventCalendarDraggingKeyContext);
}

/** The calendar clock in epoch ms. */
export function useEventCalendarNow(): number {
	return React.useContext(EventCalendarClockContext);
}

/** The rendering view of the nearest view component ("month", "week", ...). */
export function useEventCalendarViewContext(): EventCalendarViewContextValue {
	const context = React.useContext(EventCalendarViewContext);
	if (context === null) {
		throw new Error("useEventCalendarViewContext must be used inside a calendar view");
	}
	return context;
}

export interface UseEventCalendarViewResult {
	readonly view: CalendarView;
	readonly dayCount: number;
	readonly availableViews: readonly CalendarView[];
	readonly viewName: string;
	readonly setView: (view: CalendarView, options?: EventCalendarSetViewOptions) => void;
}

/** The view and its setter, inside an `EventCalendar`. */
export function useEventCalendarView(): UseEventCalendarViewResult {
	const { state, settings, api } = useEventCalendar();
	return {
		view: state.view,
		dayCount: state.dayCount,
		availableViews: settings.views,
		viewName: getViewName(settings.i18n.viewNames, state.view, state.dayCount),
		setView: api.setView,
	};
}

export interface UseEventCalendarNavigationResult {
	readonly date: Date;
	/** i18n.functions.formatTitle output for the current view. */
	readonly title: string;
	readonly visibleRange: EventCalendarDateRange;
	readonly activeRange: EventCalendarDateRange;
	readonly next: () => void;
	readonly prev: () => void;
	readonly today: () => void;
	readonly goTo: (date: Date) => void;
	/** True when the active period contains now. */
	readonly isToday: boolean;
}

/** Moving the calendar (today, previous, next, a date), inside an `EventCalendar`. */
export function useEventCalendarNavigation(): UseEventCalendarNavigationResult {
	const { state, settings, api } = useEventCalendar();
	const nowMs = useEventCalendarNow();
	const { timeZone, locale, i18n } = settings;
	const title = i18n.functions.formatTitle(state.view, {
		date: toZoned(state.date, timeZone),
		activeRange: { start: toZoned(state.activeRange.start, timeZone), end: toZoned(state.activeRange.end, timeZone) },
		visibleRange: state.visibleRange,
		locale,
	});
	return {
		date: state.date,
		title,
		visibleRange: state.visibleRange,
		activeRange: state.activeRange,
		next: api.next,
		prev: api.prev,
		today: api.today,
		goTo: api.goTo,
		isToday: nowMs >= state.activeRange.start.getTime() && nowMs < state.activeRange.end.getTime(),
	};
}

export interface UseEventCalendarSelectionResult {
	readonly selection: EventCalendarSelection;
	readonly select: EventCalendarApi["select"];
	readonly selectEvent: EventCalendarApi["selectEvent"];
	readonly clearSelection: EventCalendarApi["clearSelection"];
}

/** The selected events and their setter, inside an `EventCalendar`. */
export function useEventCalendarSelection(): UseEventCalendarSelectionResult {
	const { state, api } = useEventCalendar();
	return { selection: state.selection, select: api.select, selectEvent: api.selectEvent, clearSelection: api.clearSelection };
}

export interface UseEventCalendarInteractionsResult {
	readonly interactions: EventCalendarInteractions;
	readonly setInteractions: EventCalendarApi["setInteractions"];
}

/** The enabled interactions and their setter, inside an `EventCalendar`. */
export function useEventCalendarInteractions(): UseEventCalendarInteractionsResult {
	const { state, api } = useEventCalendar();
	return { interactions: state.interactions, setInteractions: api.setInteractions };
}

/** Expanded, sorted occurrences of the visible range (optionally narrowed to `range`). */
export function useEventCalendarOccurrences(range?: EventCalendarDateRange): readonly EventCalendarOccurrence[] {
	const { index } = useEventCalendar();
	const rangeStart = range?.start.getTime();
	const rangeEnd = range?.end.getTime();
	return React.useMemo(
		(): readonly EventCalendarOccurrence[] =>
			rangeStart === undefined || rangeEnd === undefined
				? index.occurrences
				: index.occurrences.filter((occurrence: EventCalendarOccurrence): boolean => eventsOverlap(occurrence, { start: new Date(rangeStart), end: new Date(rangeEnd) })),
		[index, rangeStart, rangeEnd],
	);
}

export interface UseEventCalendarDayResult {
	readonly segments: EventCalendarDayBucket;
	readonly isToday: boolean;
	readonly isOutside: boolean;
}

/** One day's segments and flags. */
export function useEventCalendarDay(day: Date): UseEventCalendarDayResult {
	const { index, settings, state } = useEventCalendar();
	const nowMs = useEventCalendarNow();
	const { timeZone } = settings;
	const dayKey = getDayKey(day, timeZone);
	const dayStartMs = zonedStartOfDay(day, timeZone).getTime();
	return {
		segments: index.byDay.get(dayKey) ?? EMPTY_BUCKET,
		isToday: getDayKey(new Date(nowMs), timeZone) === dayKey,
		isOutside: dayStartMs < state.activeRange.start.getTime() || dayStartMs >= state.activeRange.end.getTime(),
	};
}

export interface UseEventCalendarWeekResult {
	readonly bars: readonly EventCalendarWeekBar[];
	readonly laneCount: number;
	readonly rowStart: Date | null;
}

/**
 * The laned multi-day/all-day bars of the week row containing `day` (matched
 * by containment, so a weekends-hidden row still resolves).
 */
export function useEventCalendarWeek(day: Date): UseEventCalendarWeekResult {
	const { index, settings } = useEventCalendar();
	const { timeZone } = settings;
	const dayStartMs = zonedStartOfDay(day, timeZone).getTime();
	return React.useMemo((): UseEventCalendarWeekResult => {
		const row = index.weekRows.find((candidate): boolean => {
			const startMs = zonedStartOfDay(candidate.rowStart, timeZone).getTime();
			const endMs = addZonedDays(candidate.rowStart, DAYS_IN_ROW, timeZone).getTime();
			return dayStartMs >= startMs && dayStartMs < endMs;
		});
		const bars = row?.bars ?? EMPTY_WEEK_BARS;
		return { bars, laneCount: weekBarLaneCount(bars), rowStart: row?.rowStart ?? null };
	}, [index, timeZone, dayStartMs]);
}

export interface UseEventCalendarViewSettingsResult {
	readonly viewSettings: EventCalendarViewSettings;
	readonly setViewSettings: EventCalendarApi["setViewSettings"];
	readonly effective: Required<EventCalendarViewSettings>;
}

/** User view settings plus their effective values after falling back to the view-config props. */
export function useEventCalendarViewSettings(): UseEventCalendarViewSettingsResult {
	const { state, api } = useEventCalendar();
	const viewConfig = useEventCalendarViewConfig();
	const { viewSettings } = state;
	const effective = React.useMemo(
		(): Required<EventCalendarViewSettings> => ({
			weekends: viewSettings.weekends ?? true,
			weekNumbers: viewSettings.weekNumbers ?? viewConfig.showWeekNumbers,
			nowIndicator: viewSettings.nowIndicator ?? viewConfig.nowIndicator,
			offDays: viewSettings.offDays ?? (viewConfig.offDays !== undefined && viewConfig.offDays !== false),
		}),
		[viewSettings, viewConfig.showWeekNumbers, viewConfig.nowIndicator, viewConfig.offDays],
	);
	return { viewSettings, setViewSettings: api.setViewSettings, effective };
}
