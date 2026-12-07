// The event calendar's contract: its settings, state, API, view configuration, props, defaults and contexts (plan
// F-09: split from the 1,503-line event-calendar.tsx). The root, the typed wrapper and the hooks build on these.
//
// **Design:** one module of shapes and defaults that every part depends on (Dependency Inversion), with no behaviour
// of its own; `EventCalendarApi` (consumers) and `EventCalendarInternals` (the views' plumbing) are separate
// interfaces (Interface Segregation).

import { cva, type VariantProps } from "class-variance-authority";
import type { Locale } from "date-fns";
import * as React from "react";

import type { EventCalendarI18nConfig, EventCalendarI18nOverrides } from "./event-calendar-i18n";
import type { EventCalendarDayBucket, EventCalendarEventOrder, EventCalendarGetOccurrences, EventCalendarIndex } from "./event-calendar-lib";
import {
	CALENDAR_VIEWS,
	type CalendarEvent,
	type CalendarView,
	type EventCalendarDateRange,
	type EventCalendarDragBlockedInfo,
	type EventCalendarDragState,
	type EventCalendarEventData,
	type EventCalendarInteractions,
	type EventCalendarOccurrence,
	type EventCalendarOffDaysConfig,
	type EventCalendarProposedUpdate,
	type EventCalendarRangeInfo,
	type EventCalendarResource,
	type EventCalendarSegment,
	type EventCalendarSelection,
	type EventCalendarSlotDraft,
	type EventCalendarSlotInfo,
	type EventCalendarTimedSegment,
	type EventCalendarUpdateAdjustment,
	type EventCalendarUpdateResult,
	type EventCalendarViewSettings,
	type EventCalendarWeekBar,
	type WeekStartsOn,
} from "./event-calendar-types";

/** The views offered when no `views` prop is passed and no resources are configured. */
export const BASE_VIEWS: readonly CalendarView[] = ["month", "week", "day", "days", "agenda"];
/** Every view, the resource view included (the default when resources are configured). */
export const ALL_VIEWS: readonly CalendarView[] = CALENDAR_VIEWS;

export const DEFAULT_INTERACTIONS: EventCalendarInteractions = { drag: true, resize: true, selectSlot: true };
export const EMPTY_SELECTION: EventCalendarSelection = { eventKeys: [], slot: null };
export const EMPTY_VIEW_SETTINGS: EventCalendarViewSettings = {};
export const EMPTY_RESOURCES: readonly EventCalendarResource[] = [];
const EMPTY_SEGMENTS: readonly EventCalendarSegment[] = [];
export const EMPTY_WEEK_BARS: readonly EventCalendarWeekBar[] = [];
const EMPTY_TIMED: readonly EventCalendarTimedSegment[] = [];
export const EMPTY_BUCKET: EventCalendarDayBucket = { allDay: EMPTY_SEGMENTS, timed: EMPTY_TIMED };

export const DEFAULT_DAY_COUNT = 3;
export const DEFAULT_DAY_START_HOUR = 0;
export const DEFAULT_DAY_END_HOUR = 24;
export const DEFAULT_SLOT_DURATION_MINUTES = 30;
export const DEFAULT_SNAP_DURATION_MINUTES = 15;
export const DEFAULT_AGENDA_DAY_COUNT = 30;
/** How often the system clock re-renders the now line and "today" marks. */
const DEFAULT_NOW_INDICATOR_INTERVAL_MS = 30_000;
/** A click that lands this soon after a gesture ended belongs to that gesture. */
export const GESTURE_CLICK_GUARD_MS = 250;
export const CHIP_PRESS_GUARD_MS = 300;

/** Pointer-gesture tuning (activation distances). */
export interface EventCalendarActivationConfig {
	/** Pointer travel before a press on an event becomes a move/resize. */
	readonly moveDistancePx: number;
	/** Pointer travel before a press on empty grid becomes a drag-create. */
	readonly createDistancePx: number;
}

export const EVENT_CALENDAR_ACTIVATION: EventCalendarActivationConfig = { moveDistancePx: 5, createDistancePx: 4 };

/** The calendar's resolved configuration (defaults applied, copy merged). */
export interface EventCalendarSettings {
	readonly timeZone: string;
	readonly locale: Locale | undefined;
	readonly weekStartsOn: WeekStartsOn;
	readonly views: readonly CalendarView[];
	readonly dayStartHour: number;
	readonly dayEndHour: number;
	readonly slotDuration: number;
	readonly snapDuration: number;
	readonly agendaDayCount: number;
	readonly fixedWeeks: boolean;
	readonly showOutsideDays: boolean;
	readonly i18n: EventCalendarI18nConfig;
	readonly resources: readonly EventCalendarResource[];
	readonly weekendDays: readonly number[];
	readonly activation: EventCalendarActivationConfig;
}

/** The calendar state as the parent controls it, plus the derived ranges. */
export interface EventCalendarState {
	readonly view: CalendarView;
	/** Anchor date; navigation steps this, and both ranges derive from it. */
	readonly date: Date;
	/** Read by the "days" view only. */
	readonly dayCount: number;
	/** Full rendered grid incl. outside days — fetch remote data for THIS. */
	readonly visibleRange: EventCalendarDateRange;
	/** The logical period (the month/week itself). */
	readonly activeRange: EventCalendarDateRange;
	readonly events: readonly CalendarEvent[];
	readonly selection: EventCalendarSelection;
	readonly interactions: EventCalendarInteractions;
	readonly loading: boolean;
	readonly viewSettings: EventCalendarViewSettings;
}

export interface EventCalendarSetViewOptions {
	readonly dayCount?: number;
}

export interface EventCalendarSelectEventOptions {
	readonly additive?: boolean;
}

export interface EventCalendarOverlapCandidate extends EventCalendarDateRange {
	readonly excludeEventId?: string;
}

/** Navigation and selection actions; each one emits the matching change callback. */
export interface EventCalendarApi {
	readonly next: () => void;
	readonly prev: () => void;
	readonly today: () => void;
	readonly goTo: (date: Date) => void;
	readonly setView: (view: CalendarView, options?: EventCalendarSetViewOptions) => void;
	readonly setDayCount: (count: number) => void;
	readonly select: (selection: Partial<EventCalendarSelection>) => void;
	readonly selectEvent: (key: string, options?: EventCalendarSelectEventOptions) => void;
	readonly clearSelection: () => void;
	readonly setInteractions: (patch: Partial<EventCalendarInteractions>) => void;
	readonly setViewSettings: (patch: EventCalendarViewSettings) => void;
	readonly getOccurrencesForDay: (day: Date) => EventCalendarOccurrence[];
	readonly findOverlapping: (candidate: EventCalendarOverlapCandidate) => EventCalendarOccurrence[];
	/** TZDate in the calendar's display time zone. */
	readonly toZoned: (date: Date) => Date;
}

/** Plumbing the views and the gesture engine share; not meant for consumers. */
export interface EventCalendarInternals {
	readonly applyProposedUpdate: (update: EventCalendarProposedUpdate) => boolean;
	readonly canDrop: (update: EventCalendarProposedUpdate) => boolean;
	readonly clickEvent: (occurrence: EventCalendarOccurrence, event: React.MouseEvent<HTMLElement>) => void;
	readonly doubleClickEvent: (occurrence: EventCalendarOccurrence, event: React.MouseEvent<HTMLElement>) => void;
	readonly clickSlot: (slot: EventCalendarSlotInfo, event: React.SyntheticEvent<HTMLElement>) => void;
	readonly canSelectSlot: (draft: EventCalendarSlotDraft) => boolean;
	readonly commitSlotDraft: (draft: EventCalendarSlotDraft) => void;
	readonly dragBlocked: (occurrence: EventCalendarOccurrence, info: EventCalendarDragBlockedInfo) => void;
	readonly moreClick: (day: Date, occurrences: readonly EventCalendarOccurrence[], event: React.MouseEvent<HTMLElement>) => void;
	readonly setDrag: (drag: EventCalendarDragState | null) => void;
	readonly setSlotDraft: (draft: EventCalendarSlotDraft | null) => void;
	readonly announce: (message: string) => void;
	readonly markGestureEnd: () => void;
	readonly wasRecentGesture: () => boolean;
	readonly markChipPress: () => void;
	readonly wasRecentChipPress: () => boolean;
	/** Ask the chip of `eventId` to take focus when it (re)mounts — a commit re-keys it. */
	readonly requestFocus: (eventId: string) => void;
	readonly consumeFocusRequest: (eventId: string) => boolean;
	readonly getRootElement: () => HTMLElement | null;
	/**
	 * The calendar as of the latest commit. A pointer gesture outlives the render (and the chip) that started it, so
	 * it reads the calendar through this at every step: its drop then sees the current `events` and callbacks.
	 */
	readonly readLatest: () => EventCalendarContextValue;
}

export interface EventCalendarContextValue {
	readonly settings: EventCalendarSettings;
	readonly state: EventCalendarState;
	readonly index: EventCalendarIndex;
	readonly api: EventCalendarApi;
	readonly internals: EventCalendarInternals;
}

export interface EventCalendarDragContextValue {
	readonly drag: EventCalendarDragState | null;
	readonly slotDraft: EventCalendarSlotDraft | null;
}

/** Per-element class hooks, `cn()`-merged AFTER the built-in classes. */
export interface EventCalendarClassNames {
	readonly nav?: string;
	readonly toolbar?: string;
	readonly content?: string;
	readonly monthView?: string;
	readonly monthHeader?: string;
	readonly monthDayHeader?: string;
	readonly monthRow?: string;
	readonly monthCell?: string;
	readonly monthDayNumber?: string;
	readonly monthBar?: string;
	readonly weekNumber?: string;
	readonly dayAddButton?: string;
	readonly timeGrid?: string;
	readonly timeGridHeader?: string;
	readonly timeGutter?: string;
	readonly timeGutterLabel?: string;
	readonly dayColumn?: string;
	readonly allDaySection?: string;
	readonly allDayLabel?: string;
	readonly timedChip?: string;
	readonly resourceHeader?: string;
	readonly agendaView?: string;
	readonly agendaDay?: string;
	readonly agendaDayHeader?: string;
	readonly agendaItem?: string;
	readonly event?: string;
	readonly moreIndicator?: string;
	readonly morePopover?: string;
	readonly morePopoverHeader?: string;
	readonly navButton?: string;
	readonly title?: string;
	readonly viewSwitcherContent?: string;
	readonly viewSwitcherLabel?: string;
	readonly viewShortcut?: string;
	readonly datePickerContent?: string;
	readonly dragGhost?: string;
	readonly slotDraft?: string;
	readonly resizeHandle?: string;
	readonly noEvents?: string;
}

export interface EventCalendarRenderEventProps<TData extends EventCalendarEventData = EventCalendarEventData> {
	readonly occurrence: EventCalendarOccurrence<TData>;
	readonly segment: EventCalendarSegment<TData>;
	readonly view: CalendarView;
	readonly isDragging: boolean;
	readonly isSelected: boolean;
}

export interface EventCalendarRenderMonthCellProps {
	readonly day: Date;
	readonly segments: EventCalendarDayBucket;
	readonly isToday: boolean;
	readonly isOutside: boolean;
	readonly overflowCount: number;
	readonly defaultContent: React.ReactNode;
}

export interface EventCalendarRenderDayHeaderProps {
	readonly day: Date;
	readonly view: CalendarView;
	readonly isToday: boolean;
}

export interface EventCalendarRenderTimeGutterSlotProps {
	readonly time: Date;
	readonly hour: number;
	readonly minute: number;
}

export interface EventCalendarRenderMoreIndicatorProps {
	readonly day: Date;
	readonly count: number;
	readonly segments: readonly EventCalendarSegment[];
}

/** What `renderMoreContent` receives: the day, its OVERFLOW segments, and a way to dismiss the popover. */
export interface EventCalendarRenderMoreContentProps {
	readonly day: Date;
	readonly segments: readonly EventCalendarSegment[];
	readonly close: () => void;
}

export interface EventCalendarRenderDayColumnBackgroundProps {
	readonly day: Date;
	readonly boundsStartMin: number;
	readonly boundsEndMin: number;
	readonly totalMinutes: number;
}

export type EventCalendarNavButtonVariant = "ghost" | "outline" | "secondary" | "default";
export type EventCalendarNavButtonSize = "sm" | "default";
export type EventCalendarMorePopoverAlign = "start" | "center" | "end";

/** View-layer configuration: display props and render overrides. */
export interface EventCalendarViewConfig<TData extends EventCalendarEventData = EventCalendarEventData> {
	/** Hour the time grids scroll to on mount. */
	readonly scrollToHour: number;
	/** Draws a line at the current time in time-grid views. */
	readonly nowIndicator: boolean;
	/** Grid interval in minutes for the time-based views (gutter slots and gridlines). */
	readonly interval: number;
	/** Event rows a month cell shows before rolling the rest into "+N more". */
	readonly maxEventsPerCell: number;
	/** Week-number gutter in the month view. */
	readonly showWeekNumbers: boolean;
	/** Single-key view shortcuts (labels.viewShortcuts) while focus is inside the calendar. */
	readonly enableShortcuts: boolean;
	/** Keep the default nav pinned to the top of the scrolling ancestor. */
	readonly stickyNav: boolean;
	/** Custom per-day classes on month cells, day columns and all-day cells. */
	readonly dayClassName?: (day: Date) => string | undefined;
	/** Extra classes for the CURRENT day. */
	readonly todayClassName?: string;
	/** A "+" add affordance on month cells; fires onSlotClick like clicking the day. */
	readonly showDayAddButton: boolean;
	/** Off-day (non-working day) marking; `true` = the weekend. */
	readonly offDays?: boolean | EventCalendarOffDaysConfig;
	/** Per-element class hooks; see below. */
	readonly classNames?: EventCalendarClassNames;
	/** Swap individual view implementations. */
	readonly components?: Partial<Record<CalendarView, React.ComponentType>>;
	/** Replaces the content of event chips. */
	readonly renderEvent?: (props: EventCalendarRenderEventProps<TData>) => React.ReactNode;
	/** Replaces the content of agenda rows. */
	readonly renderAgendaEvent?: (props: EventCalendarRenderEventProps<TData>) => React.ReactNode;
	/** Agenda-only expandable details below an event row. */
	readonly renderAgendaEventDetails?: (occurrence: EventCalendarOccurrence<TData>) => React.ReactNode;
	/** Replaces the content of month cells. */
	readonly renderMonthCell?: (props: EventCalendarRenderMonthCellProps) => React.ReactNode;
	/** Replaces the day headers. */
	readonly renderDayHeader?: (props: EventCalendarRenderDayHeaderProps) => React.ReactNode;
	/** Replaces the labels of the time gutter. */
	readonly renderTimeGutterSlot?: (props: EventCalendarRenderTimeGutterSlotProps) => React.ReactNode;
	/** Replaces the "+3 more" indicator in month cells. */
	readonly renderMoreIndicator?: (props: EventCalendarRenderMoreIndicatorProps) => React.ReactNode;
	/** Replaces the "+N more" popover body (the popover is then named by the formatted day). */
	readonly renderMoreContent?: (props: EventCalendarRenderMoreContentProps) => React.ReactNode;
	/** Draws a background in a day column, such as working hours. */
	readonly renderDayColumnBackground?: (props: EventCalendarRenderDayColumnBackgroundProps) => React.ReactNode;
	/** Replaces the current-time line. */
	readonly renderNowIndicator?: (props: { readonly time: Date }) => React.ReactNode;
	/** Replaces the empty agenda. */
	readonly renderNoEvents?: () => React.ReactNode;
	/** Replaces the resource column headers. */
	readonly renderResourceHeader?: (props: { readonly resource: EventCalendarResource }) => React.ReactNode;
	/** N-day presets offered by the view switcher when the "days" view is enabled. */
	readonly dayCountPresets: readonly number[];
	/** Timed events shorter than this render the compact single-row chip layout. */
	readonly compactEventMinutes: number;
	/** "+N more" popover alignment against its trigger. */
	readonly morePopoverAlign: EventCalendarMorePopoverAlign;
	/** Now-indicator refresh cadence in milliseconds. */
	readonly nowIndicatorInterval: number;
	/** Variant applied to all nav buttons. */
	readonly navButtonVariant: EventCalendarNavButtonVariant;
	/** Size applied to all nav buttons (icon buttons use the icon twin). */
	readonly navButtonSize: EventCalendarNavButtonSize;
}

export const DEFAULT_VIEW_CONFIG: EventCalendarViewConfig = {
	scrollToHour: 7,
	nowIndicator: true,
	interval: 60,
	maxEventsPerCell: 3,
	showWeekNumbers: false,
	enableShortcuts: true,
	stickyNav: false,
	showDayAddButton: false,
	dayCountPresets: [5],
	compactEventMinutes: 45,
	morePopoverAlign: "start",
	nowIndicatorInterval: DEFAULT_NOW_INDICATOR_INTERVAL_MS,
	navButtonVariant: "ghost",
	navButtonSize: "sm",
};

export interface EventCalendarCallbacks<TData extends EventCalendarEventData = EventCalendarEventData> {
	/** Fires when an event is clicked. */
	readonly onEventClick?: (occurrence: EventCalendarOccurrence<TData>, event: React.MouseEvent<HTMLElement>) => void;
	/** Fires when an event is double-clicked, typically to edit it. */
	readonly onEventDoubleClick?: (occurrence: EventCalendarOccurrence<TData>, event: React.MouseEvent<HTMLElement>) => void;
	/** Verdict on a drag / resize / keyboard move: `false` reverts, `true` accepts, an object accepts with an adjustment. */
	readonly onEventUpdate?: (update: EventCalendarProposedUpdate<TData>) => EventCalendarUpdateResult;
	/** Decides whether a dragged event may land on a slot. */
	readonly canDropEvent?: (update: EventCalendarProposedUpdate<TData>) => boolean;
	/** A move/resize was attempted on an event that cannot be dragged; fires once per gesture. */
	readonly onDragBlocked?: (occurrence: EventCalendarOccurrence<TData>, info: EventCalendarDragBlockedInfo) => void;
	/** Fires when an empty slot is clicked. */
	readonly onSlotClick?: (slot: EventCalendarSlotInfo, event: React.SyntheticEvent<HTMLElement>) => void;
	/** Fires when a range of slots is selected, to create an event. */
	readonly onSelectSlot?: (slot: EventCalendarSlotDraft) => void;
	/** Decides whether a slot can be selected. */
	readonly canSelectSlot?: (slot: EventCalendarSlotDraft) => boolean;
	/** Fires when the visible date range changes. */
	readonly onRangeChange?: (info: EventCalendarRangeInfo) => void;
	/** Fires when the view changes. */
	readonly onViewChange?: (view: CalendarView) => void;
	/** Fires when the anchor date changes. */
	readonly onDateChange?: (date: Date) => void;
	/** Fires when the number of days in an N-day view changes. */
	readonly onDayCountChange?: (count: number) => void;
	/** Fires when the selected events change. */
	readonly onSelectionChange?: (selection: EventCalendarSelection) => void;
	/** Fires when the enabled interactions change. */
	readonly onInteractionsChange?: (interactions: EventCalendarInteractions) => void;
	/** Fires when the view settings change. */
	readonly onViewSettingsChange?: (viewSettings: EventCalendarViewSettings) => void;
	/** The next events array after an accepted update. */
	readonly onEventsChange?: (events: CalendarEvent<TData>[]) => void;
	/** "+N more" clicked; `event.preventDefault()` suppresses the built-in popover. */
	readonly onMoreClick?: (day: Date, occurrences: readonly EventCalendarOccurrence<TData>[], event: React.MouseEvent<HTMLElement>) => void;
}

export interface EventCalendarOptions<TData extends EventCalendarEventData = EventCalendarEventData> extends EventCalendarCallbacks<TData> {
	/** The events, controlled; pair with `onEventsChange`. */
	readonly events: readonly CalendarEvent<TData>[];
	/** The view, controlled: month, week, day, N days, agenda or resources. */
	readonly view: CalendarView;
	/** The anchor date, controlled. */
	readonly date: Date;
	/** The number of days in an N-day view, controlled. */
	readonly dayCount?: number;
	/** The selected events, controlled. */
	readonly selection?: EventCalendarSelection;
	/** The enabled interactions, controlled. */
	readonly interactions?: Partial<EventCalendarInteractions>;
	/** Display settings for the views, controlled. */
	readonly viewSettings?: EventCalendarViewSettings;
	/** Dims the content area and disables pointer events. */
	readonly loading?: boolean;
	/** Enabled views; defaults to `["month", "week", "day", "days", "agenda"]`, plus `"resource"` when `resources` is non-empty. */
	readonly views?: readonly CalendarView[];
	/** IANA display zone; defaults to the host zone. */
	readonly timeZone?: string;
	/** date-fns locale for every formatted string. */
	readonly locale?: Locale;
	/** First day of the week (0 = Sunday). Defaults to the `locale`'s own first day when one is set, so a German or French calendar starts on Monday; an explicit value always wins. */
	readonly weekStartsOn?: WeekStartsOn;
	/** The first hour shown in time-grid views. */
	readonly dayStartHour?: number;
	/** The last hour shown in time-grid views. */
	readonly dayEndHour?: number;
	/** Length of a clicked/created timed slot, in minutes. */
	readonly slotDuration?: number;
	/** Drag/resize/keyboard granularity, in minutes. */
	readonly snapDuration?: number;
	/** Days covered by the agenda view window. */
	readonly agendaDayCount?: number;
	/** Month view always renders 6 weeks. */
	readonly fixedWeeks?: boolean;
	/** Show leading/trailing outside days in the month view. */
	readonly showOutsideDays?: boolean;
	/** Per-key overrides of labels, view names, formats, and formatter functions. */
	readonly i18n?: EventCalendarI18nOverrides;
	/** Bookable resources for the resource view. */
	readonly resources?: readonly EventCalendarResource[];
	/** Packing prominence resolver. */
	readonly getEventPriority?: (event: CalendarEvent<TData>) => number;
	/** Occurrence sort comparator (default: earlier start, then longer duration, then key). */
	readonly eventOrder?: EventCalendarEventOrder<TData>;
	/** Custom recurrence expansion per event (plug a full RRULE engine); return `null` for the built-in one. */
	readonly getOccurrences?: EventCalendarGetOccurrences<TData>;
	/** Weekday numbers (0 = Sunday) the "weekends" toggle hides. @default [0, 6] */
	readonly weekendDays?: readonly number[];
	/** Pointer-gesture tuning. */
	readonly activation?: Partial<EventCalendarActivationConfig>;
	/** The clock ("today", the now line). Omit to follow the system clock. */
	readonly now?: Date;
}

export const eventCalendarVariants = cva("isolate flex min-h-0 min-w-0 flex-col bg-card text-card-foreground", {
	variants: {
		/** `default` (a bordered card) or `plain`. */
		variant: {
			default: "rounded-lg border border-border shadow-sm",
			plain: "",
		},
		/** The type scale: `sm` or `md`. */
		size: {
			sm: "text-xs",
			md: "text-sm",
		},
		state: {
			default: "",
			loading: "",
			disabled: "pointer-events-none opacity-50",
		},
	},
	defaultVariants: { variant: "default", size: "sm", state: "default" },
});

type EventCalendarVariantProps = Omit<VariantProps<typeof eventCalendarVariants>, "state">;

/** The host element's own props: what the calendar root passes through to its `div`. */
export type EventCalendarHostProps = Omit<React.ComponentPropsWithoutRef<"div">, "children" | "defaultValue" | "onChange" | "title" | "color">;

export interface EventCalendarProps<TData extends EventCalendarEventData = EventCalendarEventData>
	extends EventCalendarOptions<TData>, Partial<EventCalendarViewConfig<TData>>, EventCalendarVariantProps, EventCalendarHostProps {
	/** Turns off every interaction. */
	readonly disabled?: boolean;
	/** Composed slots, typically `EventCalendarNav`, `EventCalendarToolbar`, and `EventCalendarContent`. */
	readonly children?: React.ReactNode;
	/** The calendar's root element. */
	readonly ref?: React.Ref<HTMLDivElement>;
}

/** What the generic root hands the host after re-typing the TData-carrying callbacks. */
export interface EventCalendarRootProps extends Omit<EventCalendarProps, "onEventsChange" | "ref"> {
	/** Commit of an accepted update: the root maps it onto its typed events array. */
	readonly onEventCommit?: (eventId: string, patch: EventCalendarUpdateAdjustment & { readonly resourceId?: string }) => void;
}

export const EventCalendarContext = React.createContext<EventCalendarContextValue | null>(null);
export const EventCalendarDragContext = React.createContext<EventCalendarDragContextValue>({ drag: null, slotDraft: null });
export const EventCalendarViewConfigContext = React.createContext<EventCalendarViewConfig>(DEFAULT_VIEW_CONFIG);
export const EventCalendarClockContext = React.createContext<number>(0);
/** Key of the occurrence being dragged — changes only when a drag starts or ends, so chips never re-render per pointer move. */
export const EventCalendarDraggingKeyContext = React.createContext<string | null>(null);

export interface EventCalendarViewContextValue {
	readonly view: CalendarView;
}

/** The rendering view of the nearest view component. */
export const EventCalendarViewContext = React.createContext<EventCalendarViewContextValue | null>(null);
