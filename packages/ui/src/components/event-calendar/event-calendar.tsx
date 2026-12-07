"use client";

// Ported from ReUI (https://reui.io/r/base-vega/event-calendar.json): the root
// provider + container of the event calendar, its settings, and the hooks every
// view reads. Exported names, the `EventCalendarProps` option/view-config props
// and the composition contract
//   <EventCalendar><EventCalendarNav/><EventCalendarContent/></EventCalendar>
// match ReUI, with these deliberate deviations (the kit's low-level rules):
// - Fully controlled. `events`, `view` and `date` are required props and every
//   change is reported through its `on…Change` callback; `dayCount`,
//   `selection`, `interactions` and `viewSettings` are optional controlled props
//   (defaults apply when omitted, the callback still fires). ReUI's
//   `default…` uncontrolled props, its subscribable store
//   (`useEventCalendarState`, `calendar`, `useEventCalendarSelector`) and the
//   imperative `apiRef` are dropped — the parent owns the state. The only state
//   the calendar keeps is display state: the live drag/drag-create proposal and
//   the screen-reader announcement.
// - `useEventCalendar()` returns `{ settings, state, index, api, internals }`
//   (ReUI: a store instance with `getState`/`subscribe`). `api` keeps ReUI's
//   method names, each one now emitting the matching change callback.
// - Copy comes from the kit's label system (`UiKitLabels.eventCalendar`); the
//   `i18n` prop overrides it per usage (see event-calendar-i18n.ts).
// - Time is injected: pass `now` for a deterministic clock, otherwise the
//   calendar reads the system clock through a ticking external store (never a
//   render-time `new Date()`).
// - `onEventUpdate` must return its verdict (`true` / `false` / an adjustment);
//   `onMoreClick` suppresses the built-in popover through
//   `event.preventDefault()` instead of returning `false`; `onSlotClick`
//   receives a `SyntheticEvent` because keyboard activation fires it too.
// - The root is a generic function component that takes `ref` as a React 19
//   prop and forwards it to the `forwardRef` host element (`EventCalendarRoot`)
//   — `forwardRef` itself cannot carry a type parameter without a cast.
// - Event colours are tones (`CalendarEvent.color`); sizing/variant/state go
//   through CVA (`eventCalendarVariants`); `render` (Base UI useRender) props,
//   `scrollMode: "page"`, `scrollbars: "native"`, tooltips on events/nav,
//   `maxEventsPerCell: "auto"` measurement and the cursor-carry drag clone are
//   not ported (the in-grid ghost shows the drop target).
//
// Plan F-09 split the 1,503-line file by concern: the contract (`event-calendar-contract.ts`), the root's model and
// wiring hooks (`event-calendar-root-model.ts`, `event-calendar-root-wiring.ts`), the root (`event-calendar-root.tsx`),
// the typed wrapper (`event-calendar-typed.tsx`) and the hooks (`event-calendar-hooks.ts`). This module re-exports
// exactly what it exported before, so no view or consumer moves.
//
// **Design:** a façade module (one stable import) over single-responsibility parts.

export {
	ALL_VIEWS,
	BASE_VIEWS,
	DEFAULT_VIEW_CONFIG,
	EMPTY_SELECTION,
	EVENT_CALENDAR_ACTIVATION,
	EventCalendarContext,
	EventCalendarDragContext,
	EventCalendarViewConfigContext,
	EventCalendarViewContext,
	eventCalendarVariants,
	type EventCalendarActivationConfig,
	type EventCalendarApi,
	type EventCalendarCallbacks,
	type EventCalendarClassNames,
	type EventCalendarContextValue,
	type EventCalendarDragContextValue,
	type EventCalendarInternals,
	type EventCalendarMorePopoverAlign,
	type EventCalendarNavButtonSize,
	type EventCalendarNavButtonVariant,
	type EventCalendarOptions,
	type EventCalendarOverlapCandidate,
	type EventCalendarProps,
	type EventCalendarRenderDayColumnBackgroundProps,
	type EventCalendarRenderDayHeaderProps,
	type EventCalendarRenderEventProps,
	type EventCalendarRenderMonthCellProps,
	type EventCalendarRenderMoreContentProps,
	type EventCalendarRenderMoreIndicatorProps,
	type EventCalendarRenderTimeGutterSlotProps,
	type EventCalendarSelectEventOptions,
	type EventCalendarSetViewOptions,
	type EventCalendarSettings,
	type EventCalendarState,
	type EventCalendarViewConfig,
	type EventCalendarViewContextValue,
} from "./event-calendar-contract";
export { EventCalendarRoot } from "./event-calendar-root";
export { EventCalendar } from "./event-calendar-typed";
export {
	useEventCalendar,
	useEventCalendarDay,
	useEventCalendarDrag,
	useEventCalendarDraggingKey,
	useEventCalendarInteractions,
	useEventCalendarNavigation,
	useEventCalendarNow,
	useEventCalendarOccurrences,
	useEventCalendarSelection,
	useEventCalendarSettings,
	useEventCalendarView,
	useEventCalendarViewConfig,
	useEventCalendarViewContext,
	useEventCalendarViewSettings,
	useEventCalendarWeek,
	type UseEventCalendarDayResult,
	type UseEventCalendarInteractionsResult,
	type UseEventCalendarNavigationResult,
	type UseEventCalendarSelectionResult,
	type UseEventCalendarViewResult,
	type UseEventCalendarViewSettingsResult,
	type UseEventCalendarWeekResult,
} from "./event-calendar-hooks";
