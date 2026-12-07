"use client";

// The event calendar's root without the typed wrapper (plan F-09: split from the 450-line `EventCalendarRoot`). It
// composes the model hooks (`event-calendar-root-model.ts`) and the wiring hooks (`event-calendar-root-wiring.ts`)
// and provides the five contexts every part reads.
//
// **Design:** composition over one large function; the root keeps only the display state (the live drag, the slot
// draft and the announcement) and the host element.

import { assignRef } from "@workspace/ui/lib/core/merge-refs";
import { cn } from "@workspace/ui/lib/core/utils";
import * as React from "react";

import {
	EventCalendarClockContext,
	EventCalendarContext,
	EventCalendarDragContext,
	EventCalendarDraggingKeyContext,
	EventCalendarViewConfigContext,
	eventCalendarVariants,
	type EventCalendarContextValue,
	type EventCalendarDragContextValue,
	type EventCalendarHostProps,
	type EventCalendarOptions,
	type EventCalendarRootProps,
} from "./event-calendar-contract";
import { nowIntervalOf, useCalendarApi, useCalendarClock, useCalendarModel, useCalendarSettings } from "./event-calendar-root-model";
import { useCalendarInternals, useCalendarViewConfig, useRangeChangeReport, useViewShortcuts } from "./event-calendar-root-wiring";
import type { EventCalendarDragState, EventCalendarSlotDraft } from "./event-calendar-types";

/** The root's props without the calendar's options and callbacks. */
type WithoutOptions = Omit<EventCalendarRootProps, keyof EventCalendarOptions | "onEventCommit" | "disabled">;

/** The props without the calendar's options and callbacks (the destructured names are dropped, the rest kept). */
function withoutOptions(props: EventCalendarRootProps): WithoutOptions {
	const {
		events,
		view,
		date,
		dayCount,
		selection,
		interactions,
		viewSettings,
		loading,
		disabled,
		views,
		timeZone,
		locale,
		weekStartsOn,
		dayStartHour,
		dayEndHour,
		slotDuration,
		snapDuration,
		agendaDayCount,
		fixedWeeks,
		showOutsideDays,
		i18n,
		resources,
		getEventPriority,
		eventOrder,
		getOccurrences,
		weekendDays,
		activation,
		now,
		onEventClick,
		onEventDoubleClick,
		onEventUpdate,
		canDropEvent,
		onDragBlocked,
		onSlotClick,
		onSelectSlot,
		canSelectSlot,
		onRangeChange,
		onViewChange,
		onDateChange,
		onDayCountChange,
		onSelectionChange,
		onInteractionsChange,
		onViewSettingsChange,
		onMoreClick,
		onEventCommit,
		...rest
	} = props;
	return rest;
}

/** The host element's props: everything the calendar does not read itself. */
function hostPropsOf(props: EventCalendarRootProps): EventCalendarHostProps {
	const {
		scrollToHour,
		nowIndicator,
		interval,
		maxEventsPerCell,
		showWeekNumbers,
		enableShortcuts,
		stickyNav,
		dayClassName,
		todayClassName,
		showDayAddButton,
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
		dayCountPresets,
		compactEventMinutes,
		morePopoverAlign,
		nowIndicatorInterval,
		navButtonVariant,
		navButtonSize,
		variant,
		size,
		className,
		children,
		...host
	} = withoutOptions(props);
	return host;
}

/** The calendar's root without its provider, for composing the state yourself. */
export const EventCalendarRoot = React.forwardRef<HTMLDivElement, EventCalendarRootProps>(function EventCalendarRoot(props, forwardedRef): React.JSX.Element {
	const { variant, size, className, children, disabled = false } = props;
	const settings = useCalendarSettings(props);
	const nowMs = useCalendarClock(props.now, nowIntervalOf(props));
	const model = useCalendarModel(props, settings);
	const { state, index } = model;
	const api = useCalendarApi(props, settings, model, nowMs);
	const [drag, setDrag] = React.useState<EventCalendarDragState | null>(null);
	const [slotDraft, setSlotDraft] = React.useState<EventCalendarSlotDraft | null>(null);
	const [announcement, setAnnouncement] = React.useState("");
	const rootRef = React.useRef<HTMLDivElement | null>(null);
	const setRootRef = React.useCallback(
		(node: HTMLDivElement | null): void => {
			rootRef.current = node;
			assignRef(forwardedRef, node);
		},
		[forwardedRef],
	);
	// Read after each commit by pointer gestures that outlive their render (`internals.readLatest`).
	const readLatest = React.useCallback((): EventCalendarContextValue => latestRef.current, []);
	const internals = useCalendarInternals(props, state.selection, { setDrag, setSlotDraft, announce: setAnnouncement, rootRef, readLatest });
	const contextValue = React.useMemo((): EventCalendarContextValue => ({ settings, state, index, api, internals }), [settings, state, index, api, internals]);
	const latestRef = React.useRef(contextValue);
	React.useLayoutEffect((): void => {
		latestRef.current = contextValue;
	});
	const dragValue = React.useMemo((): EventCalendarDragContextValue => ({ drag, slotDraft }), [drag, slotDraft]);
	const viewConfig = useCalendarViewConfig(props);
	useRangeChangeReport(props, state, settings.timeZone);
	useViewShortcuts(rootRef, viewConfig.enableShortcuts, settings, api);

	return (
		<EventCalendarContext.Provider value={contextValue}>
			<EventCalendarDragContext.Provider value={dragValue}>
				<EventCalendarViewConfigContext.Provider value={viewConfig}>
					<EventCalendarClockContext.Provider value={nowMs}>
						<EventCalendarDraggingKeyContext.Provider value={drag?.occurrence.key ?? null}>
							<div
								ref={setRootRef}
								data-slot="event-calendar"
								data-view={state.view}
								data-loading={state.loading ? "" : undefined}
								aria-busy={state.loading}
								aria-disabled={disabled ? true : undefined}
								className={cn(eventCalendarVariants({ variant, size, state: disabled ? "disabled" : state.loading ? "loading" : "default" }), className)}
								{...hostPropsOf(props)}>
								{children}
								<div data-slot="event-calendar-announcer" aria-live="polite" className="sr-only">
									{announcement}
								</div>
							</div>
						</EventCalendarDraggingKeyContext.Provider>
					</EventCalendarClockContext.Provider>
				</EventCalendarViewConfigContext.Provider>
			</EventCalendarDragContext.Provider>
		</EventCalendarContext.Provider>
	);
});
