"use client";

// The generic `EventCalendar<TData>`: hands every callback and render prop the consumer's own typed events back
// (plan F-09: split from the 178-line wrapper in event-calendar.tsx).
//
// **Design:** the root works on untyped occurrences; this adapter (Adapter pattern) re-types each callback through
// one lookup (`withTypedEvent`), grouped by concern into three hooks (Single Responsibility): event callbacks,
// ordering and expansion, and render props. Each adapted callback keeps its own memo, so it changes identity only
// when its own prop does. No cast anywhere: a typed event is always looked up, never asserted.

import * as React from "react";

import type { EventCalendarProps, EventCalendarRenderEventProps } from "./event-calendar-contract";
import { EventCalendarRoot } from "./event-calendar-root";
import type {
	CalendarEvent,
	EventCalendarDateRange,
	EventCalendarDragBlockedInfo,
	EventCalendarEventData,
	EventCalendarOccurrence,
	EventCalendarProposedUpdate,
	EventCalendarUpdateAdjustment,
	EventCalendarUpdateResult,
} from "./event-calendar-types";

type EventsById<TData extends EventCalendarEventData> = ReadonlyMap<string, CalendarEvent<TData>>;
type OccurrenceHandler = (occurrence: EventCalendarOccurrence, event: React.MouseEvent<HTMLElement>) => void;
type TypedOccurrenceHandler<TData extends EventCalendarEventData> = (occurrence: EventCalendarOccurrence<TData>, event: React.MouseEvent<HTMLElement>) => void;
type RenderEvent = (renderProps: EventCalendarRenderEventProps) => React.ReactNode;
type TypedRenderEvent<TData extends EventCalendarEventData> = (renderProps: EventCalendarRenderEventProps<TData>) => React.ReactNode;
type EventCommit = (eventId: string, patch: EventCalendarUpdateAdjustment & { readonly resourceId?: string }) => void;

/**
 * The ONE place a callback gets the consumer's typed event back. `apply` runs on the event with id `eventId`;
 * `otherwise` is the answer when that event has left the array, which happens when the parent drops an
 * event mid-gesture (a drag that lands after its event was removed). Everything the calendar renders comes
 * from the same `events`, so render-time callers never take that path, but they share this helper.
 */
function withTypedEvent<TData extends EventCalendarEventData, TResult>(
	eventId: string,
	eventsById: EventsById<TData>,
	apply: (event: CalendarEvent<TData>) => TResult,
	otherwise: TResult,
): TResult {
	const event = eventsById.get(eventId);
	return event === undefined ? otherwise : apply(event);
}

/** A proposed update carried over to its typed occurrence. */
function typedUpdate<TData extends EventCalendarEventData>(
	update: EventCalendarProposedUpdate,
	occurrence: EventCalendarOccurrence<TData>,
): EventCalendarProposedUpdate<TData> {
	return { ...update, event: occurrence.event, occurrence };
}

/** `withTypedEvent` for an occurrence: `apply` receives the occurrence carrying its typed event. */
function withTypedOccurrence<TData extends EventCalendarEventData, TResult>(
	occurrence: EventCalendarOccurrence,
	eventsById: EventsById<TData>,
	apply: (typed: EventCalendarOccurrence<TData>) => TResult,
	otherwise: TResult,
): TResult {
	return withTypedEvent(occurrence.eventId, eventsById, (event: CalendarEvent<TData>): TResult => apply({ ...occurrence, event }), otherwise);
}

/** A click handler on typed occurrences, as the root's untyped one. */
function occurrenceHandler<TData extends EventCalendarEventData>(
	handler: TypedOccurrenceHandler<TData> | undefined,
	eventsById: EventsById<TData>,
): OccurrenceHandler | undefined {
	return handler === undefined
		? undefined
		: (occurrence: EventCalendarOccurrence, event: React.MouseEvent<HTMLElement>): void => {
				withTypedOccurrence(
					occurrence,
					eventsById,
					(typed: EventCalendarOccurrence<TData>): void => {
						handler(typed, event);
					},
					undefined,
				);
			};
}

/** A render prop on typed occurrences, as the root's untyped one. */
function renderHandler<TData extends EventCalendarEventData>(render: TypedRenderEvent<TData> | undefined, eventsById: EventsById<TData>): RenderEvent | undefined {
	return render === undefined
		? undefined
		: (renderProps: EventCalendarRenderEventProps): React.ReactNode =>
				withTypedOccurrence(
					renderProps.occurrence,
					eventsById,
					(occurrence: EventCalendarOccurrence<TData>): React.ReactNode => render({ ...renderProps, occurrence, segment: { ...renderProps.segment, occurrence } }),
					null,
				);
}

/** The root's untyped event callbacks; each `undefined` when its typed prop is unset. */
interface UntypedCallbacks {
	readonly onEventClick: OccurrenceHandler | undefined;
	readonly onEventDoubleClick: OccurrenceHandler | undefined;
	readonly onEventUpdate: ((update: EventCalendarProposedUpdate) => EventCalendarUpdateResult) | undefined;
	readonly canDropEvent: ((update: EventCalendarProposedUpdate) => boolean) | undefined;
	readonly onDragBlocked: ((occurrence: EventCalendarOccurrence, info: EventCalendarDragBlockedInfo) => void) | undefined;
	readonly onMoreClick: ((day: Date, occurrences: readonly EventCalendarOccurrence[], event: React.MouseEvent<HTMLElement>) => void) | undefined;
}

/** The event callbacks — clicks, update verdicts, drop checks, blocked drags and "+N more" — re-typed. */
function useTypedEventCallbacks<TData extends EventCalendarEventData>(props: EventCalendarProps<TData>, eventsById: EventsById<TData>): UntypedCallbacks {
	const { onEventClick, onEventDoubleClick, onEventUpdate, canDropEvent, onDragBlocked, onMoreClick } = props;
	const click = React.useMemo(() => occurrenceHandler(onEventClick, eventsById), [onEventClick, eventsById]);
	const doubleClick = React.useMemo(() => occurrenceHandler(onEventDoubleClick, eventsById), [onEventDoubleClick, eventsById]);
	const update = React.useMemo(
		() =>
			onEventUpdate === undefined
				? undefined
				: (proposed: EventCalendarProposedUpdate): EventCalendarUpdateResult =>
						withTypedOccurrence(
							proposed.occurrence,
							eventsById,
							(occurrence: EventCalendarOccurrence<TData>): EventCalendarUpdateResult => onEventUpdate(typedUpdate(proposed, occurrence)),
							false,
						),
		[onEventUpdate, eventsById],
	);
	const canDrop = React.useMemo(
		() =>
			canDropEvent === undefined
				? undefined
				: (proposed: EventCalendarProposedUpdate): boolean =>
						withTypedOccurrence(
							proposed.occurrence,
							eventsById,
							(occurrence: EventCalendarOccurrence<TData>): boolean => canDropEvent(typedUpdate(proposed, occurrence)),
							false,
						),
		[canDropEvent, eventsById],
	);
	const blocked = React.useMemo(
		() =>
			onDragBlocked === undefined
				? undefined
				: (occurrence: EventCalendarOccurrence, info: EventCalendarDragBlockedInfo): void => {
						withTypedOccurrence(
							occurrence,
							eventsById,
							(typed: EventCalendarOccurrence<TData>): void => {
								onDragBlocked(typed, info);
							},
							undefined,
						);
					},
		[onDragBlocked, eventsById],
	);
	const more = React.useMemo(
		() =>
			onMoreClick === undefined
				? undefined
				: (day: Date, occurrences: readonly EventCalendarOccurrence[], event: React.MouseEvent<HTMLElement>): void => {
						const typed = occurrences.flatMap((occurrence: EventCalendarOccurrence): EventCalendarOccurrence<TData>[] =>
							withTypedOccurrence(occurrence, eventsById, (one: EventCalendarOccurrence<TData>): EventCalendarOccurrence<TData>[] => [one], []),
						);
						onMoreClick(day, typed, event);
					},
		[onMoreClick, eventsById],
	);
	return { onEventClick: click, onEventDoubleClick: doubleClick, onEventUpdate: update, canDropEvent: canDrop, onDragBlocked: blocked, onMoreClick: more };
}

/** The root's untyped ordering, expansion and commit hooks; each `undefined` when its typed prop is unset. */
interface UntypedOrdering {
	readonly onEventCommit: EventCommit | undefined;
	readonly getEventPriority: ((event: CalendarEvent) => number) | undefined;
	readonly eventOrder: ((left: EventCalendarOccurrence, right: EventCalendarOccurrence) => number) | undefined;
	readonly getOccurrences:
		| ((event: CalendarEvent, range: EventCalendarDateRange, context: { readonly timeZone: string }) => readonly EventCalendarDateRange[] | null)
		| undefined;
}

/** The events-array commit, the packing priority, the sort order and the recurrence expansion, re-typed. */
function useTypedOrdering<TData extends EventCalendarEventData>(props: EventCalendarProps<TData>, eventsById: EventsById<TData>): UntypedOrdering {
	const { events, onEventsChange, getEventPriority, eventOrder, getOccurrences } = props;
	const commit = React.useMemo(
		() =>
			onEventsChange === undefined
				? undefined
				: (eventId: string, patch: EventCalendarUpdateAdjustment & { readonly resourceId?: string }): void => {
						onEventsChange(events.map((event: CalendarEvent<TData>): CalendarEvent<TData> => (event.id === eventId ? { ...event, ...patch } : event)));
					},
		[onEventsChange, events],
	);
	const priority = React.useMemo(
		() => (getEventPriority === undefined ? undefined : (event: CalendarEvent): number => withTypedEvent(event.id, eventsById, getEventPriority, 0)),
		[getEventPriority, eventsById],
	);
	const order = React.useMemo(
		() =>
			eventOrder === undefined
				? undefined
				: (left: EventCalendarOccurrence, right: EventCalendarOccurrence): number =>
						withTypedOccurrence(
							left,
							eventsById,
							(typedLeft: EventCalendarOccurrence<TData>): number =>
								withTypedOccurrence(right, eventsById, (typedRight: EventCalendarOccurrence<TData>): number => eventOrder(typedLeft, typedRight), 0),
							0,
						),
		[eventOrder, eventsById],
	);
	const expand = React.useMemo(
		() =>
			getOccurrences === undefined
				? undefined
				: (event: CalendarEvent, range: EventCalendarDateRange, context: { readonly timeZone: string }): readonly EventCalendarDateRange[] | null =>
						withTypedEvent(event.id, eventsById, (typed: CalendarEvent<TData>): readonly EventCalendarDateRange[] | null => getOccurrences(typed, range, context), null),
		[getOccurrences, eventsById],
	);
	return { onEventCommit: commit, getEventPriority: priority, eventOrder: order, getOccurrences: expand };
}

/** The root's untyped render props; each `undefined` when its typed prop is unset. */
interface UntypedRenders {
	readonly renderEvent: RenderEvent | undefined;
	readonly renderAgendaEvent: RenderEvent | undefined;
	readonly renderAgendaEventDetails: ((occurrence: EventCalendarOccurrence) => React.ReactNode) | undefined;
}

/** The event, agenda-row and agenda-details render props, re-typed. */
function useTypedRenders<TData extends EventCalendarEventData>(props: EventCalendarProps<TData>, eventsById: EventsById<TData>): UntypedRenders {
	const { renderEvent, renderAgendaEvent, renderAgendaEventDetails } = props;
	const event = React.useMemo(() => renderHandler(renderEvent, eventsById), [renderEvent, eventsById]);
	const agenda = React.useMemo(() => renderHandler(renderAgendaEvent, eventsById), [renderAgendaEvent, eventsById]);
	const details = React.useMemo(
		() =>
			renderAgendaEventDetails === undefined
				? undefined
				: (occurrence: EventCalendarOccurrence): React.ReactNode => withTypedOccurrence(occurrence, eventsById, renderAgendaEventDetails, null),
		[renderAgendaEventDetails, eventsById],
	);
	return { renderEvent: event, renderAgendaEvent: agenda, renderAgendaEventDetails: details };
}

/** The props the generic wrapper takes over (re-typed) instead of passing through. */
type TypedKeys =
	| "ref"
	| "events"
	| "onEventClick"
	| "onEventDoubleClick"
	| "onEventUpdate"
	| "canDropEvent"
	| "onDragBlocked"
	| "onMoreClick"
	| "onEventsChange"
	| "getEventPriority"
	| "eventOrder"
	| "getOccurrences"
	| "renderEvent"
	| "renderAgendaEvent"
	| "renderAgendaEventDetails";

/** The props passed through to the root unchanged. */
function passThroughOf<TData extends EventCalendarEventData>(props: EventCalendarProps<TData>): Omit<EventCalendarProps<TData>, TypedKeys> {
	const {
		ref,
		events,
		onEventClick,
		onEventDoubleClick,
		onEventUpdate,
		canDropEvent,
		onDragBlocked,
		onMoreClick,
		onEventsChange,
		getEventPriority,
		eventOrder,
		getOccurrences,
		renderEvent,
		renderAgendaEvent,
		renderAgendaEventDetails,
		...rest
	} = props;
	return rest;
}

/**
 * Root provider + container. Generic over the events' `data` payload: every
 * callback and render prop receives the consumer's own typed events back.
 * Composition: `<EventCalendar><EventCalendarNav/><EventCalendarContent/></EventCalendar>`.
 */
export function EventCalendar<TData extends EventCalendarEventData = EventCalendarEventData>(props: EventCalendarProps<TData>): React.JSX.Element {
	const { ref, events } = props;
	const eventsById = React.useMemo((): EventsById<TData> => new Map(events.map((event: CalendarEvent<TData>): [string, CalendarEvent<TData>] => [event.id, event])), [events]);
	const callbacks = useTypedEventCallbacks(props, eventsById);
	const ordering = useTypedOrdering(props, eventsById);
	const renders = useTypedRenders(props, eventsById);
	return (
		<EventCalendarRoot
			ref={ref}
			events={events}
			{...passThroughOf(props)}
			{...(callbacks.onEventClick === undefined ? {} : { onEventClick: callbacks.onEventClick })}
			{...(callbacks.onEventDoubleClick === undefined ? {} : { onEventDoubleClick: callbacks.onEventDoubleClick })}
			{...(callbacks.onEventUpdate === undefined ? {} : { onEventUpdate: callbacks.onEventUpdate })}
			{...(callbacks.canDropEvent === undefined ? {} : { canDropEvent: callbacks.canDropEvent })}
			{...(callbacks.onDragBlocked === undefined ? {} : { onDragBlocked: callbacks.onDragBlocked })}
			{...(callbacks.onMoreClick === undefined ? {} : { onMoreClick: callbacks.onMoreClick })}
			{...(ordering.onEventCommit === undefined ? {} : { onEventCommit: ordering.onEventCommit })}
			{...(ordering.getEventPriority === undefined ? {} : { getEventPriority: ordering.getEventPriority })}
			{...(ordering.eventOrder === undefined ? {} : { eventOrder: ordering.eventOrder })}
			{...(ordering.getOccurrences === undefined ? {} : { getOccurrences: ordering.getOccurrences })}
			{...(renders.renderEvent === undefined ? {} : { renderEvent: renders.renderEvent })}
			{...(renders.renderAgendaEvent === undefined ? {} : { renderAgendaEvent: renders.renderAgendaEvent })}
			{...(renders.renderAgendaEventDetails === undefined ? {} : { renderAgendaEventDetails: renders.renderAgendaEventDetails })}
		/>
	);
}
