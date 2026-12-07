// The time picker root's state, as small hooks (plan F-09: split from the 260-line `TimePicker` component).
//
// **Design:** Single Responsibility per hook — the value and draft (`useTimePickerValueState`), the node registry
// (`useTimePickerRegistry`), the native form reset (`useFormReset`) and the hidden form field (`useHiddenField`);
// `useTimePickerRootContext` composes them into the context every part reads (composition over one large function).

import { useUiKitLabels } from "@workspace/ui/components/ui-kit-labels-provider";
import { assignRef } from "@workspace/ui/lib/core/merge-refs";
import { resolveFieldState } from "@workspace/ui/lib/form/field-state";
import { buildTimeGrid, firstEnabledTime, type TimeGrid, type TimePickerTimeDisabled } from "@workspace/ui/lib/time-picker/time-grid";
import {
	formatTimeValue,
	parseTimeValue,
	type TimePickerGranularity,
	type TimePickerHourCycle,
	type TimePickerPeriodPosition,
	type TimePickerTime,
} from "@workspace/ui/lib/time-picker/time-values";
import * as React from "react";

import { LIST_SELECTOR, type ColumnGoal, type TimePickerContextValue, type TimePickerRegistryFields, type TimePickerValueFields } from "./time-picker-context";
import { DEFAULT_TIME_PICKER_FUNCTIONS, mergeTimePickerI18n, type TimePickerI18nConfig, type TimePickerI18nOverrides } from "./time-picker-i18n";

/** What the root's value state reads from the props. */
export interface TimePickerValueOptions {
	readonly value: string | null | undefined;
	readonly defaultValue: string | null;
	readonly onValueChange: ((value: string | null) => void) | undefined;
	readonly open: boolean | undefined;
	readonly defaultOpen: boolean;
	readonly onOpenChange: ((open: boolean) => void) | undefined;
	readonly granularity: TimePickerGranularity;
	/** `disabled` or `loading`. */
	readonly inactive: boolean;
	readonly readOnly: boolean;
	readonly requireConfirm: boolean;
}

/** The value fields of the context, and the form-reset action. */
export interface TimePickerValueState {
	readonly fields: TimePickerValueFields;
	/** Restores the initial value, as a native field does on a form reset. */
	readonly reset: () => void;
}

interface TimePickerDraft {
	readonly time: TimePickerTime | null;
}

/**
 * The committed value (controlled or not), the open state, and the `requireConfirm` draft.
 *
 * **How to use:** `const valueState = useTimePickerValueState(options);` inside the root.
 * **Where to use:** `useTimePickerRootContext` only.
 */
export function useTimePickerValueState(options: TimePickerValueOptions): TimePickerValueState {
	const { value, defaultValue, onValueChange, open: openProp, defaultOpen, onOpenChange, granularity, inactive, readOnly, requireConfirm } = options;
	const [uncontrolled, setUncontrolled] = React.useState<string | null>(defaultValue);
	/* What a form reset restores, as a native field returns to its default. */
	const [initialValue] = React.useState<string | null>(defaultValue);
	const [openState, setOpenState] = React.useState(defaultOpen);
	const [draft, setDraft] = React.useState<TimePickerDraft | null>(null);
	const open = openProp ?? openState;
	/* Every open and close drops the draft, a parent's included. */
	const [seenOpen, setSeenOpen] = React.useState(open);
	if (seenOpen !== open) {
		setSeenOpen(open);
		setDraft(null);
	}
	const rawValue = value === undefined ? uncontrolled : value;
	const raw = rawValue === "" ? null : rawValue;
	const time = parseTimeValue(raw);

	const setOpen = React.useCallback(
		(next: boolean): void => {
			if (next && inactive) {
				return;
			}
			if (openProp === undefined) {
				setOpenState(next);
			}
			onOpenChange?.(next);
		},
		[inactive, openProp, onOpenChange],
	);

	const commit = (next: TimePickerTime | null): void => {
		setDraft(null);
		const nextValue = next === null ? null : formatTimeValue(next, granularity);
		if (nextValue === raw) {
			return;
		}
		if (value === undefined) {
			setUncontrolled(nextValue);
		}
		onValueChange?.(nextValue);
	};

	const fields: TimePickerValueFields = {
		time,
		display: draft === null ? time : draft.time,
		open,
		setOpen,
		select: (next: TimePickerTime | null): void => {
			if (inactive || readOnly) {
				return;
			}
			if (requireConfirm) {
				setDraft({ time: next });
			} else {
				commit(next);
			}
		},
		commit,
		confirm: (): void => {
			if (draft !== null) {
				commit(draft.time);
			}
			if (open) {
				setOpen(false);
			}
		},
		hasDraft: draft !== null,
		discardDraft: (): void => {
			setDraft(null);
		},
	};
	return {
		fields,
		reset: (): void => {
			commit(parseTimeValue(initialValue));
		},
	};
}

/** The registry's context fields, and the nodes the hidden field hands focus to. */
export interface TimePickerRegistry {
	readonly fields: TimePickerRegistryFields;
	readonly focusTarget: React.RefObject<HTMLElement | null>;
	readonly columns: React.RefObject<HTMLElement | null>;
}

/**
 * The nodes the parts register (the focusable control, the columns) and the last column goal.
 *
 * **How to use:** `const registry = useTimePickerRegistry(ref);` — the root's ref lands on the registered control.
 * **Where to use:** `useTimePickerRootContext` only.
 */
export function useTimePickerRegistry(ref: React.ForwardedRef<HTMLElement>): TimePickerRegistry {
	const goal = React.useRef<ColumnGoal | null>(null);
	const focusTarget = React.useRef<HTMLElement | null>(null);
	const columns = React.useRef<HTMLElement | null>(null);
	const registerFocusTarget = React.useCallback(
		(node: HTMLElement | null): void => {
			if (node !== null) {
				focusTarget.current = node;
			}
			assignRef(ref, node);
		},
		[ref],
	);
	const registerColumns = React.useCallback((node: HTMLElement | null): void => {
		columns.current = node;
	}, []);
	return {
		focusTarget,
		columns,
		fields: {
			getGoal: (): ColumnGoal | null => goal.current,
			setGoal: (next: ColumnGoal): void => {
				goal.current = next;
			},
			registerFocusTarget,
			registerColumns,
			getColumns: (): HTMLElement | null => columns.current,
		},
	};
}

/**
 * Restores the value when the hidden field's form resets. Listens on the field's own root and asks for its form at
 * reset time, so a `form` attribute is honoured; the restore waits a task, like a native reset's default action,
 * because any listener may still cancel it.
 *
 * **Where to use:** the root, while it renders the hidden field (`active`).
 */
export function useFormReset(fieldRef: React.RefObject<HTMLInputElement | null>, active: boolean, reset: () => void): void {
	const resetRef = React.useRef(reset);
	React.useEffect((): void => {
		resetRef.current = reset;
	});
	React.useEffect((): (() => void) | undefined => {
		const root = fieldRef.current?.getRootNode();
		if (root === undefined) {
			return undefined;
		}
		let pending = 0;
		const onReset = (event: Event): void => {
			if (event.target !== fieldRef.current?.form) {
				return;
			}
			pending = window.setTimeout((): void => {
				if (!event.defaultPrevented) {
					resetRef.current();
				}
			});
		};
		root.addEventListener("reset", onReset, true);
		return (): void => {
			root.removeEventListener("reset", onReset, true);
			window.clearTimeout(pending);
		};
	}, [active, fieldRef]);
}

/** The hidden form field's ref and focus handling. */
export interface HiddenField {
	readonly fieldRef: React.RefObject<HTMLInputElement | null>;
	readonly setFieldRef: (node: HTMLInputElement | null) => void;
	readonly handleFieldFocus: (event: React.FocusEvent<HTMLInputElement>) => void;
}

/**
 * The hidden form field: its ref (also handed to `inputRef`) and its focus hand-off — a failed `required` check
 * focuses the hidden field, which passes focus to the control (or the first column).
 *
 * **Where to use:** the root, beside `useFormReset`.
 */
export function useHiddenField(inputRef: React.Ref<HTMLInputElement> | undefined, registry: TimePickerRegistry): HiddenField {
	const fieldRef = React.useRef<HTMLInputElement | null>(null);
	const { focusTarget, columns } = registry;
	const setFieldRef = React.useCallback(
		(node: HTMLInputElement | null): void => {
			fieldRef.current = node;
			assignRef(inputRef, node);
		},
		[inputRef],
	);
	const handleFieldFocus = React.useCallback(
		(event: React.FocusEvent<HTMLInputElement>): void => {
			const target = focusTarget.current ?? columns.current?.querySelector<HTMLElement>(LIST_SELECTOR) ?? null;
			if (target === null) {
				event.currentTarget.blur();
			} else {
				target.focus();
			}
		},
		[focusTarget, columns],
	);
	return { fieldRef, setFieldRef, handleFieldFocus };
}

/** Everything the root context is built from: the props with their defaults applied. */
export interface TimePickerRootOptions extends Omit<TimePickerValueOptions, "inactive"> {
	readonly id: string | undefined;
	readonly hourCycle: TimePickerHourCycle;
	readonly periodPosition: TimePickerPeriodPosition;
	readonly hourStep: number | undefined;
	readonly minuteStep: number | undefined;
	readonly secondStep: number | undefined;
	readonly min: string | undefined;
	readonly max: string | undefined;
	readonly isTimeDisabled: TimePickerTimeDisabled | undefined;
	readonly fade: boolean;
	readonly disabled: boolean;
	readonly loading: boolean;
	readonly invalid: boolean;
	readonly required: boolean;
	readonly label: string | undefined;
	readonly labelledBy: string | undefined;
	readonly describedBy: string | undefined;
	readonly i18n: TimePickerI18nOverrides | undefined;
}

/** The root context and what the root needs beside it. */
export interface TimePickerRoot {
	readonly context: TimePickerContextValue;
	readonly registry: TimePickerRegistry;
	readonly reset: () => void;
}

/**
 * The copy, the grid of selectable times, the value state and the registry, composed into the context.
 *
 * **How to use:** `const { context, registry, reset } = useTimePickerRootContext(options, ref);`
 * **Where to use:** the `TimePicker` root only.
 */
export function useTimePickerRootContext(options: TimePickerRootOptions, ref: React.ForwardedRef<HTMLElement>): TimePickerRoot {
	const { hourStep, minuteStep, secondStep, min, max, granularity, isTimeDisabled, hourCycle, periodPosition, disabled, loading, invalid } = options;
	const generatedId = React.useId();
	const labels = useUiKitLabels("timePicker", options.i18n?.labels);
	const functions = options.i18n?.functions;
	const i18n = React.useMemo((): TimePickerI18nConfig => mergeTimePickerI18n({ labels, functions: DEFAULT_TIME_PICKER_FUNCTIONS }, { functions }), [labels, functions]);
	const grid = React.useMemo(
		(): TimeGrid => buildTimeGrid({ hourStep, minuteStep, secondStep, min, max, granularity, isTimeDisabled }),
		[hourStep, minuteStep, secondStep, granularity, min, max, isTimeDisabled],
	);
	const firstEnabled = React.useMemo((): TimePickerTime | null => firstEnabledTime(grid), [grid]);
	const inactive = disabled || loading;
	const valueState = useTimePickerValueState({ ...options, inactive });
	const registry = useTimePickerRegistry(ref);
	const context: TimePickerContextValue = {
		...valueState.fields,
		...registry.fields,
		id: options.id ?? generatedId,
		grid,
		firstEnabled,
		hourCycle,
		granularity,
		periodPosition,
		i18n,
		disabled: inactive,
		loading,
		readOnly: options.readOnly,
		invalid,
		state: resolveFieldState({ disabled, loading, ariaInvalid: invalid }),
		requireConfirm: options.requireConfirm,
		required: options.required,
		fade: options.fade,
		label: options.label,
		labelledBy: options.labelledBy,
		describedBy: options.describedBy,
		format: (next: TimePickerTime): string =>
			i18n.functions.formatValue(next, { hourCycle, granularity, periodPosition, labels: i18n.labels, formatSegment: i18n.functions.formatSegment }),
	};
	return { context, registry, reset: valueState.reset };
}
