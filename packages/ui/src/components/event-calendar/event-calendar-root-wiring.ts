// The event calendar root's wiring: the views' internal plumbing, the view configuration, the range-change report and
// the single-key view shortcuts (plan F-09: split from the 450-line `EventCalendarRoot`).
//
// **Design:** Single Responsibility per hook; the internals are built over the consumer callbacks (Dependency
// Inversion: the views call `internals`, never a prop), and the gesture guards live in one ref the hook owns.

import * as React from "react";

import {
	CHIP_PRESS_GUARD_MS,
	DEFAULT_VIEW_CONFIG,
	GESTURE_CLICK_GUARD_MS,
	type EventCalendarApi,
	type EventCalendarContextValue,
	type EventCalendarInternals,
	type EventCalendarRootProps,
	type EventCalendarSettings,
	type EventCalendarState,
	type EventCalendarViewConfig,
} from "./event-calendar-contract";
import { getRangeKey } from "./event-calendar-lib";
import type {
	CalendarView,
	EventCalendarDragBlockedInfo,
	EventCalendarDragState,
	EventCalendarOccurrence,
	EventCalendarProposedUpdate,
	EventCalendarSelection,
	EventCalendarSlotDraft,
	EventCalendarSlotInfo,
	EventCalendarUpdateAdjustment,
	EventCalendarUpdateResult,
} from "./event-calendar-types";

interface GestureGuards {
	lastGestureEndedAt: number;
	lastChipPressAt: number;
	pendingFocusEventId: string | null;
}

/** The selection with `oldKey` renamed to `newKey`, or `null` when nothing changes. */
function remapSelectionKey(selection: EventCalendarSelection, oldKey: string, newKey: string): EventCalendarSelection | null {
	if (oldKey === newKey || !selection.eventKeys.includes(oldKey)) {
		return null;
	}
	return { ...selection, eventKeys: selection.eventKeys.map((key: string): string => (key === oldKey ? newKey : key)) };
}

/** The accepted update: the proposal itself, or the proposal with the verdict's adjustment applied. */
function resolveAdjustment(update: EventCalendarProposedUpdate, result: EventCalendarUpdateResult): Required<EventCalendarUpdateAdjustment> {
	if (result === true || result === false) {
		return { start: update.start, end: update.end, allDay: update.allDay };
	}
	return { start: result.start ?? update.start, end: result.end ?? update.end, allDay: result.allDay ?? update.allDay };
}

/** The root's display state and nodes the internals write to. */
export interface InternalsTargets {
	readonly setDrag: (drag: EventCalendarDragState | null) => void;
	readonly setSlotDraft: (draft: EventCalendarSlotDraft | null) => void;
	readonly announce: (message: string) => void;
	readonly rootRef: React.RefObject<HTMLDivElement | null>;
	/** The calendar as of the latest commit (stable). */
	readonly readLatest: () => EventCalendarContextValue;
}

/** The callbacks an accepted update reaches. */
interface UpdateCallbacks {
	readonly onEventUpdate: EventCalendarRootProps["onEventUpdate"] | undefined;
	readonly onSelectionChange: EventCalendarRootProps["onSelectionChange"] | undefined;
	readonly onEventCommit: EventCalendarRootProps["onEventCommit"] | undefined;
}

/** Applies a proposed update: asks `onEventUpdate`, keeps the selection on the moved occurrence, then commits. */
function applyUpdate(props: UpdateCallbacks, selection: EventCalendarSelection, update: EventCalendarProposedUpdate): boolean {
	const result = props.onEventUpdate?.(update) ?? true;
	if (result === false) {
		return false;
	}
	const adjusted = resolveAdjustment(update, result);
	const remapped = remapSelectionKey(selection, update.occurrence.key, `${update.event.id}::${String(adjusted.start.getTime())}`);
	if (remapped !== null) {
		props.onSelectionChange?.(remapped);
	}
	props.onEventCommit?.(update.event.id, update.resourceId === undefined ? adjusted : { ...adjusted, resourceId: update.resourceId });
	return true;
}

/** The gesture guards' half of the internals. */
type GuardInternals = Pick<EventCalendarInternals, "markGestureEnd" | "wasRecentGesture" | "markChipPress" | "wasRecentChipPress" | "requestFocus" | "consumeFocusRequest">;

/** The gesture guards: recent-gesture and recent-press checks, and the pending focus request, over one ref this hook owns. */
function useGestureGuards(): GuardInternals {
	const guards = React.useRef<GestureGuards>({ lastGestureEndedAt: 0, lastChipPressAt: 0, pendingFocusEventId: null });
	return React.useMemo(
		(): GuardInternals => ({
			markGestureEnd: (): void => {
				guards.current.lastGestureEndedAt = performance.now();
			},
			wasRecentGesture: (): boolean => performance.now() - guards.current.lastGestureEndedAt < GESTURE_CLICK_GUARD_MS,
			markChipPress: (): void => {
				guards.current.lastChipPressAt = performance.now();
			},
			wasRecentChipPress: (): boolean => performance.now() - guards.current.lastChipPressAt < CHIP_PRESS_GUARD_MS,
			requestFocus: (eventId: string): void => {
				guards.current.pendingFocusEventId = eventId;
			},
			consumeFocusRequest: (eventId: string): boolean => {
				if (guards.current.pendingFocusEventId !== eventId) {
					return false;
				}
				guards.current.pendingFocusEventId = null;
				return true;
			},
		}),
		[],
	);
}

/**
 * The views' and gesture engine's plumbing over the consumer callbacks: updates with their verdicts, clicks, slot
 * drafts, the display state setters and the gesture guards.
 *
 * **Where to use:** the root only; views read it through `useEventCalendar().internals`.
 */
export function useCalendarInternals(props: EventCalendarRootProps, selection: EventCalendarSelection, targets: InternalsTargets): EventCalendarInternals {
	const {
		canDropEvent,
		onEventUpdate,
		onSelectionChange,
		onEventCommit,
		onEventClick,
		onEventDoubleClick,
		onSlotClick,
		canSelectSlot,
		onSelectSlot,
		onDragBlocked,
		onMoreClick,
	} = props;
	const { setDrag, setSlotDraft, announce, rootRef, readLatest } = targets;
	const guards = useGestureGuards();
	return React.useMemo((): EventCalendarInternals => {
		const callbacks: UpdateCallbacks = { onEventUpdate, onSelectionChange, onEventCommit };
		return {
			canDrop: (update: EventCalendarProposedUpdate): boolean => canDropEvent?.(update) ?? true,
			applyProposedUpdate: (update: EventCalendarProposedUpdate): boolean => applyUpdate(callbacks, selection, update),
			clickEvent: (occurrence: EventCalendarOccurrence, event: React.MouseEvent<HTMLElement>): void => onEventClick?.(occurrence, event),
			doubleClickEvent: (occurrence: EventCalendarOccurrence, event: React.MouseEvent<HTMLElement>): void => onEventDoubleClick?.(occurrence, event),
			clickSlot: (slot: EventCalendarSlotInfo, event: React.SyntheticEvent<HTMLElement>): void => onSlotClick?.(slot, event),
			canSelectSlot: (draft: EventCalendarSlotDraft): boolean => canSelectSlot?.(draft) ?? true,
			commitSlotDraft: (draft: EventCalendarSlotDraft): void => {
				if (!(canSelectSlot?.(draft) ?? true)) {
					return;
				}
				onSelectSlot?.(draft);
				onSelectionChange?.({ ...selection, slot: { start: draft.start, end: draft.end, allDay: draft.allDay } });
			},
			dragBlocked: (occurrence: EventCalendarOccurrence, info: EventCalendarDragBlockedInfo): void => onDragBlocked?.(occurrence, info),
			moreClick: (day: Date, occurrences: readonly EventCalendarOccurrence[], event: React.MouseEvent<HTMLElement>): void => onMoreClick?.(day, occurrences, event),
			setDrag,
			setSlotDraft,
			announce,
			...guards,
			getRootElement: (): HTMLElement | null => rootRef.current,
			readLatest,
		};
	}, [
		canDropEvent,
		onEventUpdate,
		selection,
		onSelectionChange,
		onEventCommit,
		onEventClick,
		onEventDoubleClick,
		onSlotClick,
		canSelectSlot,
		onSelectSlot,
		onDragBlocked,
		onMoreClick,
		setDrag,
		setSlotDraft,
		announce,
		guards,
		rootRef,
		readLatest,
	]);
}

/** The view configuration's display props, defaults applied. */
function displayConfigOf(props: EventCalendarRootProps): EventCalendarViewConfig {
	return {
		scrollToHour: props.scrollToHour ?? DEFAULT_VIEW_CONFIG.scrollToHour,
		nowIndicator: props.nowIndicator ?? DEFAULT_VIEW_CONFIG.nowIndicator,
		interval: props.interval ?? DEFAULT_VIEW_CONFIG.interval,
		maxEventsPerCell: props.maxEventsPerCell ?? DEFAULT_VIEW_CONFIG.maxEventsPerCell,
		showWeekNumbers: props.showWeekNumbers ?? DEFAULT_VIEW_CONFIG.showWeekNumbers,
		enableShortcuts: props.enableShortcuts ?? DEFAULT_VIEW_CONFIG.enableShortcuts,
		stickyNav: props.stickyNav ?? DEFAULT_VIEW_CONFIG.stickyNav,
		showDayAddButton: props.showDayAddButton ?? DEFAULT_VIEW_CONFIG.showDayAddButton,
		dayCountPresets: props.dayCountPresets ?? DEFAULT_VIEW_CONFIG.dayCountPresets,
		compactEventMinutes: props.compactEventMinutes ?? DEFAULT_VIEW_CONFIG.compactEventMinutes,
		morePopoverAlign: props.morePopoverAlign ?? DEFAULT_VIEW_CONFIG.morePopoverAlign,
		nowIndicatorInterval: props.nowIndicatorInterval ?? DEFAULT_VIEW_CONFIG.nowIndicatorInterval,
		navButtonVariant: props.navButtonVariant ?? DEFAULT_VIEW_CONFIG.navButtonVariant,
		navButtonSize: props.navButtonSize ?? DEFAULT_VIEW_CONFIG.navButtonSize,
	};
}

/** The display props, defaults applied; a new object only when one of them changes. */
function useDisplayConfig(props: EventCalendarRootProps): EventCalendarViewConfig {
	const resolved = displayConfigOf(props);
	const { scrollToHour, nowIndicator, interval, maxEventsPerCell, showWeekNumbers, enableShortcuts, stickyNav } = resolved;
	const { showDayAddButton, dayCountPresets, compactEventMinutes, morePopoverAlign, nowIndicatorInterval, navButtonVariant, navButtonSize } = resolved;
	return React.useMemo(
		(): EventCalendarViewConfig => ({
			scrollToHour,
			nowIndicator,
			interval,
			maxEventsPerCell,
			showWeekNumbers,
			enableShortcuts,
			stickyNav,
			showDayAddButton,
			dayCountPresets,
			compactEventMinutes,
			morePopoverAlign,
			nowIndicatorInterval,
			navButtonVariant,
			navButtonSize,
		}),
		[
			scrollToHour,
			nowIndicator,
			interval,
			maxEventsPerCell,
			showWeekNumbers,
			enableShortcuts,
			stickyNav,
			showDayAddButton,
			dayCountPresets,
			compactEventMinutes,
			morePopoverAlign,
			nowIndicatorInterval,
			navButtonVariant,
			navButtonSize,
		],
	);
}

/** The class hooks and render overrides the props set (only those); a new object only when one of them changes. */
function useOverrides(props: EventCalendarRootProps): Partial<EventCalendarViewConfig> {
	const { dayClassName, todayClassName, offDays, classNames, components, renderEvent, renderAgendaEvent, renderAgendaEventDetails } = props;
	const {
		renderMonthCell,
		renderDayHeader,
		renderTimeGutterSlot,
		renderMoreIndicator,
		renderMoreContent,
		renderDayColumnBackground,
		renderNowIndicator,
		renderNoEvents,
		renderResourceHeader,
	} = props;
	return React.useMemo(
		(): Partial<EventCalendarViewConfig> => ({
			...(dayClassName === undefined ? {} : { dayClassName }),
			...(todayClassName === undefined ? {} : { todayClassName }),
			...(offDays === undefined ? {} : { offDays }),
			...(classNames === undefined ? {} : { classNames }),
			...(components === undefined ? {} : { components }),
			...(renderEvent === undefined ? {} : { renderEvent }),
			...(renderAgendaEvent === undefined ? {} : { renderAgendaEvent }),
			...(renderAgendaEventDetails === undefined ? {} : { renderAgendaEventDetails }),
			...(renderMonthCell === undefined ? {} : { renderMonthCell }),
			...(renderDayHeader === undefined ? {} : { renderDayHeader }),
			...(renderTimeGutterSlot === undefined ? {} : { renderTimeGutterSlot }),
			...(renderMoreIndicator === undefined ? {} : { renderMoreIndicator }),
			...(renderMoreContent === undefined ? {} : { renderMoreContent }),
			...(renderDayColumnBackground === undefined ? {} : { renderDayColumnBackground }),
			...(renderNowIndicator === undefined ? {} : { renderNowIndicator }),
			...(renderNoEvents === undefined ? {} : { renderNoEvents }),
			...(renderResourceHeader === undefined ? {} : { renderResourceHeader }),
		}),
		[
			dayClassName,
			todayClassName,
			offDays,
			classNames,
			components,
			renderEvent,
			renderAgendaEvent,
			renderAgendaEventDetails,
			renderMonthCell,
			renderDayHeader,
			renderTimeGutterSlot,
			renderMoreIndicator,
			renderMoreContent,
			renderDayColumnBackground,
			renderNowIndicator,
			renderNoEvents,
			renderResourceHeader,
		],
	);
}

/**
 * The view configuration: display props with their defaults, plus the class hooks and render overrides the props
 * set. Rebuilt only when one of them changes.
 *
 * **Where to use:** the root only; views read it through `useEventCalendarViewConfig()`.
 */
export function useCalendarViewConfig(props: EventCalendarRootProps): EventCalendarViewConfig {
	const display = useDisplayConfig(props);
	const overrides = useOverrides(props);
	return React.useMemo((): EventCalendarViewConfig => ({ ...display, ...overrides }), [display, overrides]);
}

/**
 * Reports the range through `onRangeChange`: for the initial range and whenever the view, the visible range or the
 * time zone changes.
 */
export function useRangeChangeReport(props: EventCalendarRootProps, state: EventCalendarState, timeZone: string): void {
	const { onRangeChange } = props;
	const { view, visibleRange, activeRange, date } = state;
	const rangeKey = `${view}:${getRangeKey(visibleRange)}:${timeZone}`;
	const emitRange = React.useEffectEvent((): void => {
		onRangeChange?.({ range: visibleRange, activeRange, view, date, timeZone });
	});
	React.useEffect((): void => {
		emitRange();
	}, [rangeKey]);
}

function isEditableTarget(target: EventTarget): boolean {
	return target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']") !== null);
}

/** The view a single-key shortcut selects, if any. */
function shortcutView(key: string, views: readonly CalendarView[], shortcuts: Readonly<Record<CalendarView, string>>): CalendarView | undefined {
	const normalized = key.toLowerCase();
	return views.find((view: CalendarView): boolean => shortcuts[view].toLowerCase() === normalized);
}

/**
 * Single-key view shortcuts while focus is inside the calendar. A native listener on the root (not a JSX handler):
 * the root is a layout container, not a widget.
 */
export function useViewShortcuts(rootRef: React.RefObject<HTMLDivElement | null>, enabled: boolean, settings: EventCalendarSettings, api: EventCalendarApi): void {
	const handleShortcut = React.useEffectEvent((event: KeyboardEvent): void => {
		if (event.defaultPrevented || !enabled || event.altKey || event.ctrlKey || event.metaKey || event.target === null || isEditableTarget(event.target)) {
			return;
		}
		const target = shortcutView(event.key, settings.views, settings.i18n.labels.viewShortcuts);
		if (target !== undefined) {
			event.preventDefault();
			api.setView(target);
		}
	});
	React.useEffect((): (() => void) => {
		// The root div renders unconditionally, so it is mounted here; `?.` only answers the ref's type.
		const root = rootRef.current;
		const listener = (event: KeyboardEvent): void => {
			handleShortcut(event);
		};
		root?.addEventListener("keydown", listener);
		return (): void => {
			root?.removeEventListener("keydown", listener);
		};
	}, [rootRef]);
}
