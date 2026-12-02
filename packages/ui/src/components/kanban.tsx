"use client";

// Ported from ReUI (https://reui.io/r/base-vega/kanban.json). Part names, props,
// `data-slot` / `data-dragging` / `data-disabled` attributes and composition match
// ReUI, so its docs and examples apply, with these deliberate deviations:
// - Every part forwards its ref. The generic root `Kanban<T>` takes `ref` as a
//   React 19 prop, since `forwardRef` would erase `T`; the parts use `forwardRef`.
// - The shared context is not generic: the root hands the parts each column's
//   item ids, so no part needs the item type.
// - Screen-reader instructions and announcements come from the `kanban` family
//   of `UiKitLabels`; `labels` overrides single strings, `accessibility` dnd-kit.
// - The move rules are pure, exported functions (`findKanbanItem`,
//   `moveKanbanItem`, `reorderKanbanColumns`).
// - `KanbanColumn` and `KanbanItem` take a CVA `state` (`disabled`), and a
//   `locked` prop: the part stays where it is (it cannot be dragged) but looks
//   live — a board whose columns are fixed, or whose cards are sorted, is not
//   an unavailable board. `disabled` keeps meaning "unavailable" and dims it.
// - `KanbanOverlay` renders dnd-kit's `DragOverlay`, which has no ref of its own.
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import {
	closestCenter,
	DndContext,
	DragOverlay,
	getFirstCollision,
	KeyboardSensor,
	MouseSensor,
	pointerWithin,
	rectIntersection,
	TouchSensor,
	useSensor,
	useSensors,
	type CollisionDetection,
	type DragCancelEvent,
	type DragEndEvent,
	type DraggableAttributes,
	type DraggableSyntheticListeners,
	type DragOverEvent,
	type DragOverlayProps,
	type DragStartEvent,
	type Modifiers,
	type UniqueIdentifier,
} from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
	createDragAndDropAccessibility,
	DRAG_AND_DROP_PRESETS,
	DragOverlayContext,
	findDuplicateId,
	NO_DRAG_MODIFIERS,
	sortableItemVariants,
	useIsClientMounted,
	type DragAndDropAccessibility,
	type DragAndDropLabels,
} from "@workspace/ui/components/sortable";
import { useUiKitLabels } from "@workspace/ui/components/ui-kit-labels-provider";
import { cn } from "@workspace/ui/lib/core/utils";
import { resolveFieldState } from "@workspace/ui/lib/form/field-state";
import type { UiKitLabelsOverride } from "@workspace/ui/lib/labels/ui-kit-labels";
import { findKanbanDropLocation, findKanbanItem, moveKanbanItem, reorderKanbanColumns, type KanbanItemLocation, type KanbanValue } from "@workspace/ui-kit-logic";
import * as React from "react";
import { createPortal } from "react-dom";

// The move rules (findKanbanItem, moveKanbanItem, reorderKanbanColumns) live in @workspace/ui-kit-logic
// (kanban), which the mobile kit's Kanban uses too; this module re-exports them.
export { findKanbanItem, moveKanbanItem, reorderKanbanColumns, type KanbanItemLocation, type KanbanValue };

/** Index of a list position that does not exist, as `findIndex` reports it. */
const NOT_FOUND = -1;

/** The `kanban` family of `UiKitLabels`. */
export type KanbanLabels = DragAndDropLabels;

/* -------------------------------------------------------------------------- */
/*                                   Context                                  */
/* -------------------------------------------------------------------------- */

/** What is being dragged: its id, and whether it is a column or an item. */
interface KanbanActiveDrag {
	readonly id: UniqueIdentifier;
	readonly variant: KanbanOverlayVariant;
}

interface KanbanContextValue {
	readonly columnIds: string[];
	readonly itemIdsByColumn: Readonly<Record<string, string[]>>;
	readonly activeDrag: KanbanActiveDrag | null;
	readonly modifiers: Modifiers;
}

const NO_ITEM_IDS: Readonly<Record<string, string[]>> = {};

const KanbanContext = React.createContext<KanbanContextValue>({
	columnIds: [],
	itemIdsByColumn: NO_ITEM_IDS,
	activeDrag: null,
	modifiers: NO_DRAG_MODIFIERS,
});

interface ColumnContextValue {
	readonly attributes: DraggableAttributes | undefined;
	readonly listeners: DraggableSyntheticListeners;
	readonly isDragging: boolean;
	readonly disabled: boolean;
}

const ColumnContext = React.createContext<ColumnContextValue>({ attributes: undefined, listeners: undefined, isDragging: false, disabled: false });

interface ItemContextValue {
	/** The card's keyboard and screen-reader drag props (role, tab stop, description); they belong on the handle, beside its listeners. */
	readonly attributes: DraggableAttributes | undefined;
	readonly listeners: DraggableSyntheticListeners;
	/** Marks the handle as the activator, so focus returns to it after a keyboard drag. */
	readonly setActivatorNodeRef: ((element: HTMLElement | null) => void) | undefined;
	readonly isDragging: boolean;
	readonly disabled: boolean;
}

const ItemContext = React.createContext<ItemContextValue>({ attributes: undefined, listeners: undefined, setActivatorNodeRef: undefined, isDragging: false, disabled: false });

const OVERLAY_COLUMN_CONTEXT: ColumnContextValue = { attributes: undefined, listeners: undefined, isDragging: true, disabled: false };
const OVERLAY_ITEM_CONTEXT: ItemContextValue = { attributes: undefined, listeners: undefined, setActivatorNodeRef: undefined, isDragging: true, disabled: false };

/* -------------------------------------------------------------------------- */
/*                                    Root                                    */
/* -------------------------------------------------------------------------- */

export interface KanbanMoveEvent {
	readonly event: DragEndEvent;
	readonly activeContainer: string;
	readonly activeIndex: number;
	readonly overContainer: string;
	readonly overIndex: number;
}

export type KanbanCommitKind = "item" | "column";

export interface KanbanCommitMeta<T> {
	readonly kind: KanbanCommitKind;
	readonly event: DragEndEvent;
	readonly activeContainer: string;
	readonly activeIndex: number;
	readonly overContainer: string;
	readonly overIndex: number;
	readonly previousValue: KanbanValue<T>;
}

export interface KanbanRootProps<T> extends Omit<useRender.ComponentProps<"div">, "children" | "onDragStart" | "onDragEnd"> {
	/** The current state of columns and their items. */
	readonly value: KanbanValue<T>;
	/** Fired when items move within or between columns. In the default mode it also fires during the drag to render the live preview, so avoid persisting from here directly. */
	readonly onValueChange: (value: KanbanValue<T>) => void;
	/** The unique id of an item (unique across every column) — what its `KanbanItem value` carries. */
	readonly getItemValue: (item: T) => string;
	/** The `KanbanBoard`, and optionally a `KanbanOverlay`. */
	readonly children: React.ReactNode;
	/** Take over applying item moves (no live preview); column reorders still apply. */
	readonly onMove?: ((event: KanbanMoveEvent) => void) | undefined;
	/** Fired once per completed move, with where it started and the value before the drag. */
	readonly onValueCommit?: ((value: KanbanValue<T>, meta: KanbanCommitMeta<T>) => void) | undefined;
	/** Undo the live-preview moves when a drag is cancelled (Escape). */
	readonly restoreOnCancel?: boolean | undefined;
	/** Raw dnd-kit passthrough, fired when a drag starts. */
	readonly onDragStart?: ((event: DragStartEvent) => void) | undefined;
	/** Raw dnd-kit passthrough, fired after internal cleanup and before the final `onValueChange`/`onMove` call. In the default mode, `onValueChange` has already fired during dragOver. */
	readonly onDragEnd?: ((event: DragEndEvent) => void) | undefined;
	/** Raw dnd-kit passthrough, fired when a drag is cancelled. */
	readonly onDragCancel?: ((event: DragCancelEvent) => void) | undefined;
	/** Replaces dnd-kit accessibility settings (announcements, instructions) built from `labels`. */
	readonly accessibility?: DragAndDropAccessibility | undefined;
	/** dnd-kit modifiers applied to the drag. */
	readonly modifiers?: Modifiers | undefined;
	/** Per-usage overrides of the `kanban` copy from `UiKitLabelsProvider`. */
	readonly labels?: UiKitLabelsOverride<"kanban"> | undefined;
}

interface DragOrigin<T> {
	readonly value: KanbanValue<T>;
	readonly container: string;
	readonly index: number;
}

/** Where the drag started, or `null` for an id the board does not hold (a `KanbanItem` whose value is not in `value`). */
function locateDragOrigin<T>(snapshot: KanbanValue<T>, getItemValue: (item: T) => string, id: UniqueIdentifier): DragOrigin<T> | null {
	const columnIndex = Object.keys(snapshot).findIndex((key) => key === id);
	if (columnIndex !== NOT_FOUND) {
		return { value: snapshot, container: String(id), index: columnIndex };
	}
	const location = findKanbanItem(snapshot, getItemValue, id);
	return location === undefined ? null : { value: snapshot, container: location.container, index: location.index };
}

/**
 * A drag-and-drop board over any item type. Fully controlled: `value` maps each
 * column id to its items, `onValueChange` receives every change (items preview
 * their new place while dragging). Items move within and across columns, and
 * columns reorder by their `KanbanColumnHandle`, by mouse, touch or keyboard.
 */
function Kanban<T>({
	ref,
	value,
	onValueChange,
	getItemValue,
	children,
	className,
	render,
	onMove,
	onValueCommit,
	restoreOnCancel = false,
	onDragStart,
	onDragEnd,
	onDragCancel,
	accessibility,
	modifiers = NO_DRAG_MODIFIERS,
	labels: labelsOverride,
	...props
}: KanbanRootProps<T>): React.ReactElement {
	const labels = useUiKitLabels("kanban", labelsOverride);
	const columns = value;
	const [activeId, setActiveId] = React.useState<UniqueIdentifier | null>(null);

	// Always-current mirrors so the drag handlers read fresh values without
	// widening their dependency arrays. The handlers only fire after commit, so
	// syncing the mirrors in a layout effect is safe.
	const valueRef = React.useRef(value);
	const getItemValueRef = React.useRef(getItemValue);
	React.useLayoutEffect((): void => {
		valueRef.current = value;
		getItemValueRef.current = getItemValue;
	});
	const dragOriginRef = React.useRef<DragOrigin<T> | null>(null);
	const lastOverIdRef = React.useRef<UniqueIdentifier | null>(null);

	const sensors = useSensors(
		useSensor(MouseSensor, DRAG_AND_DROP_PRESETS.mouse),
		useSensor(TouchSensor, DRAG_AND_DROP_PRESETS.touch),
		useSensor(KeyboardSensor, DRAG_AND_DROP_PRESETS.keyboard),
	);

	const resolvedAccessibility = React.useMemo((): DragAndDropAccessibility => createDragAndDropAccessibility(labels, accessibility), [labels, accessibility]);

	const columnIds = React.useMemo((): string[] => Object.keys(columns), [columns]);

	const itemIdsByColumn = React.useMemo((): Record<string, string[]> => {
		const byColumn: Record<string, string[]> = {};
		for (const [key, items] of Object.entries(columns)) {
			byColumn[key] = items.map(getItemValue);
		}
		const duplicate = process.env.NODE_ENV === "production" ? undefined : findDuplicateId(Object.values(byColumn).flat());
		if (duplicate !== undefined) {
			console.warn(`[Kanban] Duplicate item id "${duplicate}". Item ids must be unique across all columns, or drag and drop will misbehave.`);
		}
		return byColumn;
	}, [columns, getItemValue]);

	const isColumn = React.useCallback((id: UniqueIdentifier): boolean => columnIds.some((key) => key === id), [columnIds]);

	// The droppable under the pointer, not the one the dragged rect overlaps
	// most: in the gap between columns that overlap flips with every live-preview
	// move, and each flip re-runs dragOver until React bails out.
	const collisionDetection = React.useCallback<CollisionDetection>(
		(args) => {
			if (isColumn(args.active.id)) {
				return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((container) => isColumn(container.id)) });
			}
			// Keyboard drags carry no pointer.
			if (args.pointerCoordinates === null) {
				return rectIntersection(args);
			}
			let overId = getFirstCollision(pointerWithin(args), "id");
			if (overId !== null) {
				// Over a column's empty space: resolve to its closest item, if any.
				if (isColumn(overId)) {
					const itemIds = new Set(itemIdsByColumn[String(overId)]);
					const [closest] = closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((container) => itemIds.has(String(container.id))) });
					overId = closest?.id ?? overId;
				}
				lastOverIdRef.current = overId;
				return [{ id: overId }];
			}
			// Between droppables: hold the last target so the preview stays put.
			return lastOverIdRef.current === null ? rectIntersection(args) : [{ id: lastOverIdRef.current }];
		},
		[isColumn, itemIdsByColumn],
	);

	// A column reorder that moved (reorderKanbanColumns returned a board), dropped on column `overId`.
	const commitColumnMove = React.useCallback(
		(next: KanbanValue<T>, event: DragEndEvent, overId: UniqueIdentifier): void => {
			const origin = dragOriginRef.current;
			if (onValueCommit === undefined || origin === null) {
				return;
			}
			const id = event.active.id;
			onValueCommit(next, {
				kind: "column",
				event,
				activeContainer: String(id),
				activeIndex: origin.index,
				overContainer: String(overId),
				overIndex: Object.keys(next).findIndex((key) => key === id),
				previousValue: origin.value,
			});
		},
		[onValueCommit],
	);

	// An item drag that finished with the board at `finalValue`: commits when the item left where it started.
	const commitItemMove = React.useCallback(
		(finalValue: KanbanValue<T>, event: DragEndEvent): void => {
			const origin = dragOriginRef.current;
			if (onValueCommit === undefined || origin === null) {
				return;
			}
			const location = findKanbanItem(finalValue, getItemValueRef.current, event.active.id);
			if (location === undefined || (location.container === origin.container && location.index === origin.index)) {
				return;
			}
			onValueCommit(finalValue, {
				kind: "item",
				event,
				activeContainer: origin.container,
				activeIndex: origin.index,
				overContainer: location.container,
				overIndex: location.index,
				previousValue: origin.value,
			});
		},
		[onValueCommit],
	);

	const handleDragStart = React.useCallback(
		(event: DragStartEvent): void => {
			lastOverIdRef.current = null;
			setActiveId(event.active.id);
			onDragStart?.(event);
			if (onValueCommit !== undefined || restoreOnCancel) {
				dragOriginRef.current = locateDragOrigin(valueRef.current, getItemValueRef.current, event.active.id);
			}
		},
		[onDragStart, onValueCommit, restoreOnCancel],
	);

	// Live preview: an item takes its new place while it is dragged.
	const handleDragOver = React.useCallback(
		(event: DragOverEvent): void => {
			const { active, over } = event;
			if (onMove !== undefined || over === null || isColumn(active.id)) {
				return;
			}
			const next = moveKanbanItem(columns, getItemValue, active.id, over.id);
			if (next !== null) {
				onValueChange(next);
			}
		},
		[columns, getItemValue, isColumn, onMove, onValueChange],
	);

	const handleDragCancel = React.useCallback(
		(event: DragCancelEvent): void => {
			const origin = dragOriginRef.current;
			if (origin !== null && onMove === undefined) {
				if (restoreOnCancel) {
					// Escape / cancel: undo the live-preview reshuffle applied during dragOver.
					onValueChange(origin.value);
				} else {
					// No restore requested: the live preview stays visible, so commit it.
					commitItemMove(valueRef.current, event);
				}
			}
			dragOriginRef.current = null;
			lastOverIdRef.current = null;
			setActiveId(null);
			onDragCancel?.(event);
		},
		[restoreOnCancel, onMove, onValueChange, onDragCancel, commitItemMove],
	);

	const handleDragEnd = React.useCallback(
		(event: DragEndEvent): void => {
			const { active, over } = event;
			lastOverIdRef.current = null;
			setActiveId(null);
			onDragEnd?.(event);

			const finish = (): void => {
				dragOriginRef.current = null;
			};

			if (over === null) {
				// Released over nothing: the live preview may already have moved the item.
				commitItemMove(valueRef.current, event);
				finish();
				return;
			}

			if (isColumn(active.id)) {
				// Column drags only collide with columns; an unknown target moves nothing.
				const next = reorderKanbanColumns(columns, active.id, over.id);
				if (next !== null) {
					onValueChange(next);
					commitColumnMove(next, event, over.id);
				}
				finish();
				return;
			}

			if (onMove !== undefined) {
				const from = findKanbanItem(columns, getItemValue, active.id);
				const to = findKanbanDropLocation(columns, getItemValue, over.id);
				if (from !== undefined && to !== undefined) {
					onMove({ event, activeContainer: from.container, activeIndex: from.index, overContainer: to.container, overIndex: to.index });
				}
				// The consumer owns item moves in this mode, so they never commit here.
				finish();
				return;
			}

			// Cross-column moves were applied during dragOver; only a same-column reorder is left.
			const next = moveKanbanItem(columns, getItemValue, active.id, over.id);
			const from = findKanbanItem(columns, getItemValue, active.id);
			const overContainer = isColumn(over.id) ? String(over.id) : findKanbanItem(columns, getItemValue, over.id)?.container;
			if (next !== null && from !== undefined && from.container === overContainer) {
				onValueChange(next);
				commitItemMove(next, event);
			} else {
				commitItemMove(columns, event);
			}
			finish();
		},
		[columns, getItemValue, isColumn, onValueChange, onMove, onDragEnd, commitColumnMove, commitItemMove],
	);

	const activeDrag = React.useMemo(
		(): KanbanActiveDrag | null => (activeId === null ? null : { id: activeId, variant: isColumn(activeId) ? "column" : "item" }),
		[activeId, isColumn],
	);
	const contextValue = React.useMemo((): KanbanContextValue => ({ columnIds, itemIdsByColumn, activeDrag, modifiers }), [columnIds, itemIdsByColumn, activeDrag, modifiers]);

	const element = useRender({
		ref,
		defaultTagName: "div",
		render,
		props: mergeProps<"div">(
			{
				className: cn(activeId !== null && "cursor-grabbing!", className),
				children,
			},
			props,
		),
		state: { slot: "kanban", dragging: activeId !== null },
	});

	// dnd-kit numbers its screen-reader description ids from a global counter, which differs between
	// the server render and the browser; a stable id from React keeps hydration matching.
	const dndContextId = React.useId();

	return (
		<KanbanContext.Provider value={contextValue}>
			<DndContext
				id={dndContextId}
				sensors={sensors}
				modifiers={modifiers}
				accessibility={resolvedAccessibility}
				measuring={DRAG_AND_DROP_PRESETS.measuring}
				collisionDetection={collisionDetection}
				onDragStart={handleDragStart}
				onDragOver={handleDragOver}
				onDragEnd={handleDragEnd}
				onDragCancel={handleDragCancel}>
				{element}
			</DndContext>
		</KanbanContext.Provider>
	);
}

/* -------------------------------------------------------------------------- */
/*                                    Board                                   */
/* -------------------------------------------------------------------------- */

export type KanbanBoardProps = useRender.ComponentProps<"div">;

/** The columns' layout and their sortable context (columns reorder here). */
const KanbanBoard = React.forwardRef<HTMLDivElement, KanbanBoardProps>(function KanbanBoard({ className, render, children, ...props }, ref): React.ReactElement {
	const { columnIds } = React.useContext(KanbanContext);
	const element = useRender({
		ref,
		defaultTagName: "div",
		render,
		props: mergeProps<"div">({ className: cn("grid auto-rows-fr gap-4 sm:grid-cols-3", className), children }, props),
		state: { slot: "kanban-board" },
	});
	return (
		<SortableContext items={columnIds} strategy={rectSortingStrategy}>
			{element}
		</SortableContext>
	);
});

/* -------------------------------------------------------------------------- */
/*                                   Column                                   */
/* -------------------------------------------------------------------------- */

export interface KanbanColumnProps extends useRender.ComponentProps<"div"> {
	/** The column's id — its key in the Kanban `value`. */
	readonly value: string;
	/** Unavailable: cannot be dragged, and is drawn dimmed. */
	readonly disabled?: boolean | undefined;
	/** Fixed in place: cannot be dragged, but is drawn as usual (`data-locked`). */
	readonly locked?: boolean | undefined;
}

/** One column of the board, identified by its `value`. Moved by its `KanbanColumnHandle`. */
const KanbanColumn = React.forwardRef<HTMLDivElement, KanbanColumnProps>(function KanbanColumn(
	{ value, className, render, disabled = false, locked = false, "aria-invalid": ariaInvalid, children, ...props },
	ref,
): React.ReactElement {
	const isOverlay = React.useContext(DragOverlayContext);
	const isFixed = disabled || locked;
	const { setNodeRef, transform, transition, attributes, listeners, isDragging } = useSortable({
		id: value,
		disabled: isFixed || isOverlay,
		animateLayoutChanges: DRAG_AND_DROP_PRESETS.animateLayoutChanges,
	});
	const { activeDrag } = React.useContext(KanbanContext);
	const isColumnDragging = activeDrag?.variant === "column";
	const state = resolveFieldState({ disabled, ariaInvalid });
	const style = React.useMemo((): React.CSSProperties => ({ transition, transform: CSS.Transform.toString(transform) }), [transition, transform]);
	const columnContext = React.useMemo(
		(): ColumnContextValue => (isOverlay ? OVERLAY_COLUMN_CONTEXT : { attributes, listeners, isDragging: isColumnDragging, disabled: isFixed }),
		[isOverlay, attributes, listeners, isColumnDragging, isFixed],
	);

	const element = useRender({
		ref: isOverlay ? ref : [ref, setNodeRef],
		defaultTagName: "div",
		render,
		props: mergeProps<"div">(
			isOverlay
				? { className: cn("group/kanban-column flex flex-col", className), children }
				: {
						"aria-invalid": ariaInvalid,
						style,
						className: cn("group/kanban-column flex flex-col", sortableItemVariants({ dragging: isDragging, state }), className),
						children,
					},
			props,
		),
		state: isOverlay
			? { slot: "kanban-column", value, dragging: true, disabled: false, locked: false }
			: { slot: "kanban-column", value, dragging: isDragging, disabled, locked: locked && !disabled },
	});

	return <ColumnContext.Provider value={columnContext}>{element}</ColumnContext.Provider>;
});

export interface KanbanColumnHandleProps extends useRender.ComponentProps<"div"> {
	/** Show the grab / grabbing cursor. */
	readonly cursor?: boolean | undefined;
}

/** Drags its column. Revealed on column hover and on keyboard focus. */
const KanbanColumnHandle = React.forwardRef<HTMLDivElement, KanbanColumnHandleProps>(function KanbanColumnHandle(
	{ className, render, cursor = true, children, ...props },
	ref,
): React.ReactElement {
	const { attributes, listeners, isDragging, disabled } = React.useContext(ColumnContext);
	const cursorClass = isDragging ? "cursor-grabbing!" : "cursor-grab!";
	return useRender({
		ref,
		defaultTagName: "div",
		render,
		props: mergeProps<"div">(
			{
				...attributes,
				...listeners,
				className: cn(
					// Keyboard focus shows it too. focus-within would also match the focus
					// a mousedown gives the handle, so it would stay shown after a drag.
					"opacity-0 transition-opacity group-hover/kanban-column:opacity-100 focus-visible:opacity-100 has-focus-visible:opacity-100 motion-reduce:transition-none",
					cursor && cursorClass,
					className,
				),
				children,
			},
			props,
		),
		state: { slot: "kanban-column-handle", dragging: isDragging, disabled },
	});
});

/* -------------------------------------------------------------------------- */
/*                                    Item                                    */
/* -------------------------------------------------------------------------- */

export interface KanbanItemProps extends useRender.ComponentProps<"div"> {
	/** The item's id — what `getItemValue` returns for it. */
	readonly value: string;
	/** Unavailable: cannot be dragged, and is drawn dimmed. */
	readonly disabled?: boolean | undefined;
	/** Fixed in place: cannot be dragged, but is drawn as usual (`data-locked`). */
	readonly locked?: boolean | undefined;
}

/** One card, identified by its `value`. Moved by its `KanbanItemHandle`. */
const KanbanItem = React.forwardRef<HTMLDivElement, KanbanItemProps>(function KanbanItem(
	{ value, className, render, disabled = false, locked = false, "aria-invalid": ariaInvalid, children, ...props },
	ref,
): React.ReactElement {
	const isOverlay = React.useContext(DragOverlayContext);
	const isFixed = disabled || locked;
	const { setNodeRef, setActivatorNodeRef, transform, transition, attributes, listeners, isDragging } = useSortable({
		id: value,
		disabled: isFixed || isOverlay,
		animateLayoutChanges: DRAG_AND_DROP_PRESETS.animateLayoutChanges,
	});
	const { activeDrag } = React.useContext(KanbanContext);
	const isItemDragging = activeDrag?.variant === "item";
	const state = resolveFieldState({ disabled, ariaInvalid });
	const style = React.useMemo((): React.CSSProperties => ({ transition, transform: CSS.Transform.toString(transform) }), [transition, transform]);
	const itemContext = React.useMemo(
		(): ItemContextValue => (isOverlay ? OVERLAY_ITEM_CONTEXT : { attributes, listeners, setActivatorNodeRef, isDragging: isItemDragging, disabled: isFixed }),
		[isOverlay, attributes, listeners, setActivatorNodeRef, isItemDragging, isFixed],
	);

	const element = useRender({
		ref: isOverlay ? ref : [ref, setNodeRef],
		defaultTagName: "div",
		render,
		props: mergeProps<"div">(
			isOverlay
				? { className: cn(className), children }
				: {
						"aria-invalid": ariaInvalid,
						style,
						className: cn(sortableItemVariants({ dragging: isDragging, state }), className),
						children,
					},
			props,
		),
		state: isOverlay
			? { slot: "kanban-item", value, dragging: true, disabled: false, locked: false }
			: { slot: "kanban-item", value, dragging: isDragging, disabled, locked: locked && !disabled },
	});

	return <ItemContext.Provider value={itemContext}>{element}</ItemContext.Provider>;
});

export interface KanbanItemHandleProps extends useRender.ComponentProps<"div"> {
	/** Show the grab / grabbing cursor. */
	readonly cursor?: boolean | undefined;
}

/** The part of an item that starts a drag. Without one, nothing in the item is a drag source. */
const KanbanItemHandle = React.forwardRef<HTMLDivElement, KanbanItemHandleProps>(function KanbanItemHandle(
	{ className, render, cursor = true, children, ...props },
	ref,
): React.ReactElement {
	const { attributes, listeners, setActivatorNodeRef, isDragging, disabled } = React.useContext(ItemContext);
	const cursorClass = isDragging ? "cursor-grabbing!" : "cursor-grab!";
	// The handle is the drag source, so it carries the keyboard and screen-reader props too: a tab stop announced as a
	// button, whose Space / Enter starts the same drag its pointer listeners do.
	return useRender({
		ref: setActivatorNodeRef === undefined ? ref : [ref, setActivatorNodeRef],
		defaultTagName: "div",
		render,
		props: mergeProps<"div">({ ...attributes, ...listeners, className: cn(cursor && cursorClass, className), children }, props),
		state: { slot: "kanban-item-handle", dragging: isDragging, disabled },
	});
});

/* -------------------------------------------------------------------------- */
/*                               Column content                               */
/* -------------------------------------------------------------------------- */

export interface KanbanColumnContentProps extends useRender.ComponentProps<"div"> {
	/** The column's id — the same `value` as its `KanbanColumn`. */
	readonly value: string;
}

/** The column's item list and its sortable context. Throws for a column id not in the Kanban `value`. */
const KanbanColumnContent = React.forwardRef<HTMLDivElement, KanbanColumnContentProps>(function KanbanColumnContent(
	{ value, className, render, children, ...props },
	ref,
): React.ReactElement {
	const { itemIdsByColumn, columnIds } = React.useContext(KanbanContext);
	const itemIds = itemIdsByColumn[value];
	if (itemIds === undefined) {
		throw new Error(`KanbanColumnContent: column "${value}" was not found in the Kanban value. Available columns: ${columnIds.join(", ") || "(none)"}.`);
	}
	const element = useRender({
		ref,
		defaultTagName: "div",
		render,
		props: mergeProps<"div">({ className: cn("flex flex-col gap-2", className), children }, props),
		state: { slot: "kanban-column-content" },
	});
	return (
		<SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
			{element}
		</SortableContext>
	);
});

/* -------------------------------------------------------------------------- */
/*                                   Overlay                                  */
/* -------------------------------------------------------------------------- */

export type KanbanOverlayVariant = "column" | "item";

export interface KanbanOverlayRenderParams {
	readonly value: UniqueIdentifier;
	readonly variant: KanbanOverlayVariant;
}

export interface KanbanOverlayProps extends Omit<DragOverlayProps, "children"> {
	/** What follows the pointer while dragging; a function receives the dragged id and whether it is a column or an item. */
	readonly children?: React.ReactNode | ((params: KanbanOverlayRenderParams) => React.ReactNode);
}

function isOverlayRenderFunction(children: KanbanOverlayProps["children"]): children is (params: KanbanOverlayRenderParams) => React.ReactNode {
	return children instanceof Function;
}

/** The drag preview. Render the dragged column or item inside it (static copies: they do not register as sortable). */
function KanbanOverlay({ children, className, ...props }: KanbanOverlayProps): React.ReactElement | null {
	const { activeDrag, modifiers } = React.useContext(KanbanContext);
	const mounted = useIsClientMounted();
	if (!mounted) {
		return null;
	}
	let content: React.ReactNode = null;
	if (activeDrag !== null) {
		content = isOverlayRenderFunction(children) ? children({ value: activeDrag.id, variant: activeDrag.variant }) : children;
	}
	return createPortal(
		<DragOverlay dropAnimation={DRAG_AND_DROP_PRESETS.dropAnimation} modifiers={modifiers} className={cn(activeDrag !== null && "cursor-grabbing", className)} {...props}>
			<DragOverlayContext.Provider value>{content}</DragOverlayContext.Provider>
		</DragOverlay>,
		document.body,
	);
}

export { Kanban, KanbanBoard, KanbanColumn, KanbanColumnHandle, KanbanItem, KanbanItemHandle, KanbanColumnContent, KanbanOverlay };
