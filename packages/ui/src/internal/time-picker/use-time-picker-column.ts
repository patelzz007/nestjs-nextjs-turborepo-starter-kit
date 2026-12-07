// A time picker column's state and keyboard, as hooks (plan F-09: split from the 270-line `TimePickerColumn`).
//
// **Design:** Single Responsibility per hook — the rows and selection (`useColumnRows`), centring the highlighted row
// (`useCenterHighlighted`), and picking by pointer or keyboard (`useColumnInput`). The keyboard rules themselves are
// pure functions in `time-picker-column-model.ts`; these hooks only bind them to React and the DOM.

import { hasGlobalConstructor } from "@workspace/shared";
import { pickColumnTime } from "@workspace/ui/lib/time-picker/time-grid";
import { normalizeTyped, sameTime, type TimePickerColumnType } from "@workspace/ui/lib/time-picker/time-values";
import * as React from "react";

import {
	arrowStart,
	columnFlags,
	columnOptions,
	columnValueOf,
	fallbackListPeriod,
	highlightFor,
	MIDNIGHT,
	navigationTarget,
	OPTION_ROW_SELECTOR,
	syncOverflow,
	typeaheadTarget,
	type TimePickerOption,
	type TimePickerOptionValue,
	type TypeaheadBuffer,
} from "./time-picker-column-model";
import { LIST_SELECTOR, type TimePickerContextValue } from "./time-picker-context";

/** A column's rows and where the selection and the keyboard sit. */
export interface ColumnRows {
	readonly options: readonly TimePickerOption[];
	/** The displayed time's value in this column, if any. */
	readonly current: TimePickerOptionValue | undefined;
	readonly selectedIndex: number;
	/** The indexes of the selectable rows, in order. */
	readonly enabled: readonly number[];
	readonly highlightIndex: number;
}

/**
 * The column's rows from the context's grid and displayed time, and the selected and highlighted rows.
 *
 * **Where to use:** `TimePickerColumn` only.
 */
export function useColumnRows(context: TimePickerContextValue, type: TimePickerColumnType): ColumnRows {
	const { display, grid, hourCycle, i18n, firstEnabled } = context;
	const displayHour = display?.hour;
	const displayMinute = display?.minute;
	const flags = React.useMemo((): boolean[] => columnFlags(type, grid, displayHour, displayMinute), [type, grid, displayHour, displayMinute]);
	const options = columnOptions(type, grid, flags, hourCycle, fallbackListPeriod(display, firstEnabled), i18n);
	const current = display === null ? undefined : columnValueOf(display, type);
	const selectedIndex = options.findIndex((option: TimePickerOption): boolean => option.value === current);
	const enabled = options.flatMap((option: TimePickerOption, index: number): number[] => (option.disabled ? [] : [index]));
	const first = firstEnabled !== null && display === null ? columnValueOf(firstEnabled, type) : undefined;
	return { options, current, selectedIndex, enabled, highlightIndex: highlightFor(options, enabled, selectedIndex, current, first) };
}

/**
 * Centres the highlighted row, instantly, whenever it changes, and again when the list resizes: rows take their height
 * from the style, which can settle after mount. `offsetTop` ignores the popup's zoom-in transform; `scrollIntoView`
 * would not, and would scroll the page too.
 */
export function useCenterHighlighted(listRef: React.RefObject<HTMLDivElement | null>, highlightedId: string | undefined): void {
	React.useLayoutEffect((): (() => void) | undefined => {
		const list = listRef.current;
		if (list === null) {
			return undefined;
		}
		const center = (): void => {
			const option = highlightedId === undefined ? null : list.ownerDocument.getElementById(highlightedId);
			if (option !== null) {
				list.scrollTop = option.offsetTop - (list.clientHeight - option.offsetHeight) / 2;
			}
			syncOverflow(list);
		};
		center();
		if (!hasGlobalConstructor("ResizeObserver")) {
			return undefined;
		}
		const observer = new ResizeObserver(center);
		observer.observe(list);
		return (): void => {
			observer.disconnect();
		};
	}, [listRef, highlightedId]);
}

/** The column's stable listbox handlers. */
export interface ColumnInput {
	readonly handleKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => void;
	readonly handleClick: (event: React.MouseEvent<HTMLDivElement>) => void;
}

/** Moves focus to the neighbouring column's list (ArrowLeft / ArrowRight). */
function focusNeighbourColumn(context: TimePickerContextValue, event: React.KeyboardEvent<HTMLDivElement>): void {
	event.preventDefault();
	const lists = Array.from(context.getColumns()?.querySelectorAll<HTMLElement>(LIST_SELECTOR) ?? []);
	const at = lists.indexOf(event.currentTarget);
	lists[at + (event.key === "ArrowRight" ? 1 : -1)]?.focus();
}

/** The keys a column handles itself, beside navigation and typeahead; `true` when the key was one of them. */
function handleActionKey(
	context: TimePickerContextValue,
	rows: ColumnRows,
	pick: (option: TimePickerOption | undefined) => void,
	event: React.KeyboardEvent<HTMLDivElement>,
): boolean {
	const highlighted = rows.options[rows.highlightIndex];
	switch (event.key) {
		case "ArrowLeft":
		case "ArrowRight":
			focusNeighbourColumn(context, event);
			return true;
		case " ":
		case "Enter":
			event.preventDefault();
			if (rows.highlightIndex !== rows.selectedIndex) {
				pick(highlighted);
			}
			if (event.key === "Enter") {
				context.confirm();
			}
			return true;
		case "Escape":
			/* Inline, Escape drops a draft; in the popover it closes it. */
			if (!context.open && context.hasDraft) {
				event.preventDefault();
				event.stopPropagation();
				context.discardDraft();
			}
			return true;
		default:
			return false;
	}
}

/**
 * Picking by click, arrows, Home / End, PageUp / PageDown, Space / Enter and typeahead. Selection follows the
 * keyboard, like a native wheel. The handlers read this render's rows through refs, so the listbox gets stable props.
 *
 * **Where to use:** `TimePickerColumn` only.
 */
export function useColumnInput(context: TimePickerContextValue, type: TimePickerColumnType, rows: ColumnRows, editable: boolean): ColumnInput {
	const typeahead = React.useRef<TypeaheadBuffer>({ text: "", at: 0 });
	const { display, grid } = context;

	const pick = (option: TimePickerOption | undefined): void => {
		/* Aim from the last goal while the value is still what it produced, so
		   09:15 through a clamped 08:30 comes back to 09:15, not 09:30. */
		const kept = context.getGoal();
		const base = kept !== null && sameTime(kept.result, display) ? kept.goal : (display ?? MIDNIGHT);
		// Nothing to pick: no row, a disabled row, a picker that cannot change, or a value no enabled time keeps.
		const picked = option === undefined || option.disabled || !editable ? null : pickColumnTime(grid, base, type, option.value);
		if (picked === null) {
			return;
		}
		context.setGoal(picked);
		context.select(picked.result);
	};

	const keyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
		if (event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) {
			return;
		}
		if (event.altKey) {
			if (event.key === "ArrowUp" && context.open) {
				event.preventDefault();
				context.confirm();
			}
			return;
		}
		const position = arrowStart(rows.options, rows.selectedIndex, rows.highlightIndex, rows.current, event.key === "ArrowDown" || event.key === "PageDown");
		const target = navigationTarget(event.key, rows.enabled, position);
		if (target !== null) {
			event.preventDefault();
			if (target !== undefined) {
				pick(rows.options[target]);
			}
			return;
		}
		if (handleActionKey(context, rows, pick, event)) {
			return;
		}
		const key = normalizeTyped(event.key);
		if (key.length !== 1) {
			return;
		}
		const result = typeaheadTarget(type, rows.options, key, event.timeStamp, typeahead.current, rows.highlightIndex);
		typeahead.current = result.buffer;
		if (result.index !== -1) {
			event.preventDefault();
			pick(rows.options[result.index]);
		}
	};

	const keyDownRef = React.useRef(keyDown);
	const pickRef = React.useRef(pick);
	const optionsRef = React.useRef(rows.options);
	React.useLayoutEffect((): void => {
		keyDownRef.current = keyDown;
		pickRef.current = pick;
		optionsRef.current = rows.options;
	});

	const handleKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLDivElement>): void => {
		keyDownRef.current(event);
	}, []);

	/* One listener for every row: a click picks the row it landed in. */
	const handleClick = React.useCallback((event: React.MouseEvent<HTMLDivElement>): void => {
		// The row the click landed in, read from the event's path (the target up to the window).
		const row = event.nativeEvent.composedPath().find((node: EventTarget): node is HTMLElement => node instanceof HTMLElement && node.matches(OPTION_ROW_SELECTOR));
		if (row === undefined) {
			return;
		}
		pickRef.current(optionsRef.current[Number(row.dataset.optionIndex)]);
	}, []);

	return { handleKeyDown, handleClick };
}
