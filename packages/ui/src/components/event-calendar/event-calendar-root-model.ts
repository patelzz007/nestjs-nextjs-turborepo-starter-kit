// The event calendar root's derived model: the clock, the resolved settings, the controlled state with its ranges
// and event index, and the consumer API (plan F-09: split from the 450-line `EventCalendarRoot`).
//
// **Design:** Single Responsibility per hook — each derives one part of the context from the props, memoised on
// exactly what it reads, so a change to one part never rebuilds the others. The root composes them.

import { useUiKitLabels } from "@workspace/ui/components/ui-kit-labels-provider";
import type { Locale } from "date-fns";
import * as React from "react";

import {
	ALL_VIEWS,
	BASE_VIEWS,
	DEFAULT_AGENDA_DAY_COUNT,
	DEFAULT_DAY_COUNT,
	DEFAULT_DAY_END_HOUR,
	DEFAULT_DAY_START_HOUR,
	DEFAULT_INTERACTIONS,
	DEFAULT_SLOT_DURATION_MINUTES,
	DEFAULT_SNAP_DURATION_MINUTES,
	DEFAULT_VIEW_CONFIG,
	EMPTY_BUCKET,
	EMPTY_RESOURCES,
	EMPTY_SELECTION,
	EMPTY_VIEW_SETTINGS,
	EVENT_CALENDAR_ACTIVATION,
	type EventCalendarActivationConfig,
	type EventCalendarApi,
	type EventCalendarOverlapCandidate,
	type EventCalendarRootProps,
	type EventCalendarSelectEventOptions,
	type EventCalendarSetViewOptions,
	type EventCalendarSettings,
	type EventCalendarState,
} from "./event-calendar-contract";
import { mergeEventCalendarI18n, type EventCalendarI18nConfig } from "./event-calendar-i18n";
import {
	buildEventIndex,
	createPriorityEventOrder,
	DEFAULT_WEEKEND_DAYS,
	eventsOverlap,
	getDayKey,
	getViewDateRange,
	stepDate,
	toZoned,
	type EventCalendarEventOrder,
	type EventCalendarIndex,
} from "./event-calendar-lib";
import type {
	CalendarView,
	EventCalendarInteractions,
	EventCalendarOccurrence,
	EventCalendarSegment,
	EventCalendarSelection,
	EventCalendarViewSettings,
	WeekStartsOn,
} from "./event-calendar-types";

/** System-clock store: one interval per cadence, snapshots quantized so they stay stable between ticks. */
function readClock(intervalMs: number): number {
	return Math.floor(Date.now() / intervalMs) * intervalMs;
}

function subscribeClock(intervalMs: number, listener: () => void): () => void {
	const timer = setInterval(listener, intervalMs);
	window.addEventListener("focus", listener);
	document.addEventListener("visibilitychange", listener);
	return (): void => {
		clearInterval(timer);
		window.removeEventListener("focus", listener);
		document.removeEventListener("visibilitychange", listener);
	};
}

function noopUnsubscribe(): void {
	return;
}

/** The calendar clock in epoch ms: the injected `now`, else the ticking system clock. */
export function useCalendarClock(now: Date | undefined, intervalMs: number): number {
	const subscribe = React.useCallback((listener: () => void): (() => void) => (now === undefined ? subscribeClock(intervalMs, listener) : noopUnsubscribe), [now, intervalMs]);
	const getSnapshot = React.useCallback((): number => now?.getTime() ?? readClock(intervalMs), [now, intervalMs]);
	return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function resolveTimeZone(timeZone: string | undefined): string {
	return timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function resolveWeekStartsOn(weekStartsOn: WeekStartsOn | undefined, locale: Locale | undefined): WeekStartsOn {
	// Locale-first default: a de/fr locale gets Monday weeks without also setting weekStartsOn.
	return weekStartsOn ?? locale?.options?.weekStartsOn ?? 0;
}

/**
 * The resolved settings: the time zone, week start, views, hours, durations, copy and activation, defaults applied.
 *
 * **Where to use:** the root only; parts read them through `useEventCalendarSettings()`.
 */
export function useCalendarSettings(props: EventCalendarRootProps): EventCalendarSettings {
	const { locale, i18n, activation } = props;
	const labels = useUiKitLabels("eventCalendar");
	const timeZone = resolveTimeZone(props.timeZone);
	const weekStartsOn = resolveWeekStartsOn(props.weekStartsOn, locale);
	const resources = props.resources ?? EMPTY_RESOURCES;
	const views = props.views ?? (resources.length > 0 ? ALL_VIEWS : BASE_VIEWS);
	const dayStartHour = props.dayStartHour ?? DEFAULT_DAY_START_HOUR;
	const dayEndHour = props.dayEndHour ?? DEFAULT_DAY_END_HOUR;
	const slotDuration = props.slotDuration ?? DEFAULT_SLOT_DURATION_MINUTES;
	const snapDuration = props.snapDuration ?? DEFAULT_SNAP_DURATION_MINUTES;
	const agendaDayCount = props.agendaDayCount ?? DEFAULT_AGENDA_DAY_COUNT;
	const fixedWeeks = props.fixedWeeks ?? true;
	const showOutsideDays = props.showOutsideDays ?? true;
	const weekendDays = props.weekendDays ?? DEFAULT_WEEKEND_DAYS;
	const resolvedI18n = React.useMemo((): EventCalendarI18nConfig => mergeEventCalendarI18n(labels, i18n), [labels, i18n]);
	const resolvedActivation = React.useMemo((): EventCalendarActivationConfig => ({ ...EVENT_CALENDAR_ACTIVATION, ...activation }), [activation]);
	return React.useMemo(
		(): EventCalendarSettings => ({
			timeZone,
			locale,
			weekStartsOn,
			views,
			dayStartHour,
			dayEndHour,
			slotDuration,
			snapDuration,
			agendaDayCount,
			fixedWeeks,
			showOutsideDays,
			i18n: resolvedI18n,
			resources,
			weekendDays,
			activation: resolvedActivation,
		}),
		[
			timeZone,
			locale,
			weekStartsOn,
			views,
			dayStartHour,
			dayEndHour,
			slotDuration,
			snapDuration,
			agendaDayCount,
			fixedWeeks,
			showOutsideDays,
			resolvedI18n,
			resources,
			weekendDays,
			resolvedActivation,
		],
	);
}

/** The controlled state with its derived ranges, and the event index over the visible range. */
export interface CalendarModel {
	readonly state: EventCalendarState;
	readonly index: EventCalendarIndex;
}

/**
 * The state the parent controls (view, date, day count, selection, interactions, view settings), its visible and
 * active ranges, and the indexed occurrences of the visible range.
 *
 * **Where to use:** the root only.
 */
export function useCalendarModel(props: EventCalendarRootProps, settings: EventCalendarSettings): CalendarModel {
	const { events, date, eventOrder, getEventPriority, getOccurrences, interactions: interactionsProp } = props;
	const { timeZone, weekStartsOn, agendaDayCount, fixedWeeks, views } = settings;
	const view = views.includes(props.view) ? props.view : (views.at(0) ?? props.view);
	const dayCount = Math.max(1, props.dayCount ?? DEFAULT_DAY_COUNT);
	const selection = props.selection ?? EMPTY_SELECTION;
	const viewSettings = props.viewSettings ?? EMPTY_VIEW_SETTINGS;
	const loading = props.loading ?? false;
	const interactions = React.useMemo((): EventCalendarInteractions => ({ ...DEFAULT_INTERACTIONS, ...interactionsProp }), [interactionsProp]);
	const dateMs = date.getTime();
	const ranges = React.useMemo(
		() => getViewDateRange(view, new Date(dateMs), { timeZone, weekStartsOn, dayCount, agendaDayCount, fixedWeeks }),
		[view, dateMs, timeZone, weekStartsOn, dayCount, agendaDayCount, fixedWeeks],
	);
	const { visibleRange, activeRange } = ranges;
	const order = React.useMemo(
		(): EventCalendarEventOrder | undefined => eventOrder ?? (getEventPriority === undefined ? undefined : createPriorityEventOrder(getEventPriority)),
		[eventOrder, getEventPriority],
	);
	const index = React.useMemo(
		(): EventCalendarIndex =>
			buildEventIndex(events, visibleRange, {
				timeZone,
				weekStartsOn,
				...(order === undefined ? {} : { eventOrder: order }),
				...(getOccurrences === undefined ? {} : { getOccurrences }),
			}),
		[events, visibleRange, timeZone, weekStartsOn, order, getOccurrences],
	);
	const state = React.useMemo(
		(): EventCalendarState => ({ view, date, dayCount, visibleRange, activeRange, events, selection, interactions, loading, viewSettings }),
		[view, date, dayCount, visibleRange, activeRange, events, selection, interactions, loading, viewSettings],
	);
	return { state, index };
}

/** The selection after `selectEvent(key)`: the key alone, or toggled into the selection when additive. */
function selectedAfter(selection: EventCalendarSelection, key: string, options: EventCalendarSelectEventOptions | undefined): EventCalendarSelection {
	const additive = options?.additive ?? false;
	const toggled = selection.eventKeys.includes(key) ? selection.eventKeys.filter((existing: string): boolean => existing !== key) : [...selection.eventKeys, key];
	return { ...selection, eventKeys: additive ? toggled : [key] };
}

/**
 * The consumer API: navigation, view, selection, interactions and view-settings actions, each emitting its change
 * callback, plus occurrence queries over the index.
 *
 * **Where to use:** the root only; consumers read it through `useEventCalendar().api` and the narrower hooks.
 */
export function useCalendarApi(props: EventCalendarRootProps, settings: EventCalendarSettings, model: CalendarModel, nowMs: number): EventCalendarApi {
	const { onDateChange, onDayCountChange, onViewChange, onSelectionChange, onInteractionsChange, onViewSettingsChange } = props;
	const { timeZone, agendaDayCount, views } = settings;
	const { state, index } = model;
	const { view, date, dayCount, selection, interactions, viewSettings } = state;
	const stepOptions = React.useMemo(() => ({ timeZone, dayCount, agendaDayCount }), [timeZone, dayCount, agendaDayCount]);
	return React.useMemo((): EventCalendarApi => {
		const setSelection = (next: EventCalendarSelection): void => onSelectionChange?.(next);
		return {
			next: (): void => onDateChange?.(stepDate(view, date, 1, stepOptions)),
			prev: (): void => onDateChange?.(stepDate(view, date, -1, stepOptions)),
			today: (): void => onDateChange?.(new Date(nowMs)),
			goTo: (target: Date): void => onDateChange?.(target),
			setView: (next: CalendarView, options?: EventCalendarSetViewOptions): void => {
				if (options?.dayCount !== undefined) {
					onDayCountChange?.(Math.max(1, options.dayCount));
				}
				if (views.includes(next)) {
					onViewChange?.(next);
				}
			},
			setDayCount: (count: number): void => onDayCountChange?.(Math.max(1, count)),
			select: (partial: Partial<EventCalendarSelection>): void => {
				setSelection({ eventKeys: partial.eventKeys ?? selection.eventKeys, slot: partial.slot === undefined ? selection.slot : partial.slot });
			},
			selectEvent: (key: string, options?: EventCalendarSelectEventOptions): void => {
				setSelection(selectedAfter(selection, key, options));
			},
			clearSelection: (): void => {
				setSelection(EMPTY_SELECTION);
			},
			setInteractions: (patch: Partial<EventCalendarInteractions>): void => onInteractionsChange?.({ ...interactions, ...patch }),
			setViewSettings: (patch: EventCalendarViewSettings): void => onViewSettingsChange?.({ ...viewSettings, ...patch }),
			getOccurrencesForDay: (day: Date): EventCalendarOccurrence[] => {
				const bucket = index.byDay.get(getDayKey(day, timeZone)) ?? EMPTY_BUCKET;
				// An occurrence has one segment per day, in `allDay` or in `timed`, so no key repeats.
				return [...bucket.allDay, ...bucket.timed].map((segment: EventCalendarSegment): EventCalendarOccurrence => segment.occurrence);
			},
			findOverlapping: (candidate: EventCalendarOverlapCandidate): EventCalendarOccurrence[] =>
				index.occurrences.filter((occurrence: EventCalendarOccurrence): boolean => occurrence.eventId !== candidate.excludeEventId && eventsOverlap(occurrence, candidate)),
			toZoned: (value: Date): Date => toZoned(value, timeZone),
		};
	}, [
		view,
		date,
		stepOptions,
		nowMs,
		views,
		selection,
		interactions,
		viewSettings,
		index,
		timeZone,
		onDateChange,
		onDayCountChange,
		onViewChange,
		onSelectionChange,
		onInteractionsChange,
		onViewSettingsChange,
	]);
}

/** The clock cadence the root reads: the `nowIndicatorInterval` prop, else the default. */
export function nowIntervalOf(props: EventCalendarRootProps): number {
	return props.nowIndicatorInterval ?? DEFAULT_VIEW_CONFIG.nowIndicatorInterval;
}
