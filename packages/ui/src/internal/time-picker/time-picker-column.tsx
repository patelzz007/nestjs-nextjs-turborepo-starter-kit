"use client";

// One time picker unit as a listbox (plan F-09: split from components/time-picker.tsx). The rows and keyboard live in
// `use-time-picker-column.ts` and `time-picker-column-model.ts`; this file only renders.
//
// **Design:** a presentational component over the column hooks (Single Responsibility); it reads the picker through
// the context contract, not the root (Dependency Inversion).

import { cn } from "@workspace/ui/lib/core/utils";
import type { TimePickerColumnType } from "@workspace/ui/lib/time-picker/time-values";
import * as React from "react";

import { COLUMN_CLASS, isColumnHidden, LABEL_CLASS, LIST_CLASS, OPTION_CLASS, syncOverflow, type TimePickerOption } from "./time-picker-column-model";
import { useTimePickerContext } from "./time-picker-context";
import { useCenterHighlighted, useColumnInput, useColumnRows } from "./use-time-picker-column";

export type TimePickerColumnProps = Omit<React.ComponentPropsWithoutRef<"div">, "children"> & {
	/** Renders nothing for a unit the granularity or the hour cycle leaves out. */
	readonly type: TimePickerColumnType;
	/** Header text. Defaults to the label for the type. */
	readonly label?: React.ReactNode;
};

function handleListScroll(event: React.UIEvent<HTMLDivElement>): void {
	syncOverflow(event.currentTarget);
}

/**
 * One unit as a listbox. Selection follows the keyboard, like a native wheel.
 * Renders nothing for a unit the granularity or the hour cycle leaves out.
 */
export const TimePickerColumn = React.forwardRef<HTMLDivElement, TimePickerColumnProps>(function TimePickerColumn(
	{ type, label, className, ...props },
	ref,
): React.JSX.Element | null {
	const context = useTimePickerContext("TimePickerColumn");
	const baseId = React.useId();
	const listRef = React.useRef<HTMLDivElement>(null);
	const rows = useColumnRows(context, type);
	const { options, selectedIndex, highlightIndex } = rows;
	const highlighted = options[highlightIndex];
	const optionId = (option: TimePickerOption): string => `${baseId}-${String(option.value)}`;
	const highlightedId = highlighted === undefined ? undefined : optionId(highlighted);
	const interactive = !context.disabled;
	const editable = interactive && !context.readOnly;
	useCenterHighlighted(listRef, highlightedId);
	const { handleKeyDown, handleClick } = useColumnInput(context, type, rows, editable);

	if (isColumnHidden(type, context.hourCycle, context.granularity)) {
		return null;
	}

	const headerId = `${baseId}-label`;

	return (
		<div ref={ref} data-slot="time-picker-column" data-type={type} className={cn(COLUMN_CLASS, className)} {...props}>
			<div id={headerId} data-slot="time-picker-column-label" className={LABEL_CLASS}>
				{label ?? context.i18n.labels[type]}
			</div>
			<div
				ref={listRef}
				role="listbox"
				aria-labelledby={headerId}
				aria-describedby={`${context.id}-current`}
				aria-activedescendant={highlightedId}
				aria-disabled={context.disabled ? true : undefined}
				aria-readonly={context.readOnly ? true : undefined}
				tabIndex={interactive ? 0 : -1}
				data-slot="time-picker-column-list"
				data-empty={highlighted === undefined ? "" : undefined}
				data-fade={context.fade ? "" : undefined}
				onKeyDown={interactive ? handleKeyDown : undefined}
				onClick={editable ? handleClick : undefined}
				onScroll={handleListScroll}
				className={LIST_CLASS}>
				{options.map((option: TimePickerOption, index: number): React.JSX.Element => (
					<div
						key={option.value}
						id={optionId(option)}
						role="option"
						aria-selected={index === selectedIndex}
						aria-disabled={option.disabled ? true : undefined}
						data-highlighted={index === highlightIndex ? "" : undefined}
						data-option-index={index}
						data-slot="time-picker-option"
						className={OPTION_CLASS}>
						{option.label}
					</div>
				))}
			</div>
		</div>
	);
});
