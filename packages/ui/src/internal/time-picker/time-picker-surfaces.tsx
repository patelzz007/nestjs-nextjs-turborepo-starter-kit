"use client";

// Where the time picker's columns render: the popover content, the inline panel, and the row of columns (plan F-09:
// split from components/time-picker.tsx).
//
// **Design:** each surface is a small presentational component over the context (Single Responsibility); children
// replace the default columns and footer (Open/Closed — composition over configuration).

import type { BaseUIEvent } from "@base-ui/react/types";
import { PopoverContent } from "@workspace/ui/components/popover";
import { assignRef } from "@workspace/ui/lib/core/merge-refs";
import { cn } from "@workspace/ui/lib/core/utils";
import * as React from "react";

import { TimePickerColumn } from "./time-picker-column";
import { SurfaceContext, useTimePickerContext } from "./time-picker-context";
import { TimePickerFooter } from "./time-picker-footer";
import { timePickerPanelVariants } from "./time-picker-variants";

const TABBABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export type TimePickerContentProps = React.ComponentPropsWithoutRef<typeof PopoverContent>;
export type TimePickerPanelProps = React.ComponentPropsWithoutRef<"div">;
export type TimePickerColumnsProps = React.ComponentPropsWithoutRef<"div">;

/** Tab cycles inside the popup, as in a date picker dialog. */
function cycleTabFocus(event: React.KeyboardEvent<HTMLDivElement>): void {
	if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) {
		return;
	}
	const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(TABBABLE));
	const active = event.currentTarget.ownerDocument.activeElement;
	const first = items.at(0);
	const last = items.at(-1);
	if (!event.shiftKey && active === last) {
		event.preventDefault();
		first?.focus();
	} else if (event.shiftKey && active === first) {
		event.preventDefault();
		last?.focus();
	}
}

/**
 * The row of columns: one per unit the picker needs by default. Always left
 * to right, because a time reads hour first in right-to-left text too.
 */
export const TimePickerColumns = React.forwardRef<HTMLDivElement, TimePickerColumnsProps>(function TimePickerColumns(
	{ className, children, ...props },
	ref,
): React.JSX.Element {
	const context = useTimePickerContext("TimePickerColumns");
	const { display, granularity, registerColumns } = context;
	const setRef = React.useCallback(
		(node: HTMLDivElement | null): void => {
			registerColumns(node);
			assignRef(ref, node);
		},
		[registerColumns, ref],
	);
	const period = context.hourCycle === 12 ? <TimePickerColumn type="period" /> : null;
	return (
		<div dir="ltr" data-slot="time-picker-columns" className={cn("flex divide-x", className)} {...props} ref={setRef}>
			<span id={`${context.id}-current`} hidden>
				{display === null ? context.i18n.labels.placeholder : context.format(display)}
			</span>
			{children === undefined ? (
				<>
					{context.periodPosition === "start" ? period : null}
					<TimePickerColumn type="hour" />
					{granularity === "hour" ? null : <TimePickerColumn type="minute" />}
					{granularity === "second" ? <TimePickerColumn type="second" /> : null}
					{context.periodPosition === "end" ? period : null}
				</>
			) : (
				children
			)}
		</div>
	);
});

/** The popover: columns and footer by default. */
export const TimePickerContent = React.forwardRef<HTMLDivElement, TimePickerContentProps>(function TimePickerContent(
	{ className, align = "start", onKeyDown, children, ...props },
	ref,
): React.JSX.Element {
	const context = useTimePickerContext("TimePickerContent");
	const handleKeyDown = React.useCallback(
		(event: BaseUIEvent<React.KeyboardEvent<HTMLDivElement>>): void => {
			onKeyDown?.(event);
			if (!event.defaultPrevented) {
				cycleTabFocus(event);
			}
		},
		[onKeyDown],
	);
	return (
		<PopoverContent
			ref={ref}
			align={align}
			aria-labelledby={context.labelledBy}
			aria-label={context.labelledBy === undefined ? (context.label ?? context.i18n.labels.panelLabel) : undefined}
			className={cn("w-auto gap-0 overflow-hidden p-0", className)}
			onKeyDown={handleKeyDown}
			{...props}>
			<SurfaceContext.Provider value="popup">
				{children === undefined ? (
					<>
						<TimePickerColumns />
						<TimePickerFooter />
					</>
				) : (
					children
				)}
			</SurfaceContext.Provider>
		</PopoverContent>
	);
});

/**
 * The columns and the footer, rendered in place: put it straight inside a
 * `TimePicker`, with no trigger or content, for an always-open picker.
 */
export const TimePickerPanel = React.forwardRef<HTMLDivElement, TimePickerPanelProps>(function TimePickerPanel({ className, children, ...props }, ref): React.JSX.Element {
	const context = useTimePickerContext("TimePickerPanel");
	const inline = React.useContext(SurfaceContext) === "inline";
	return (
		<div
			ref={ref}
			role={inline ? "group" : undefined}
			aria-labelledby={inline ? context.labelledBy : undefined}
			aria-label={inline && context.labelledBy === undefined ? (context.label ?? context.i18n.labels.panelLabel) : undefined}
			data-slot="time-picker-panel"
			data-disabled={context.disabled ? "" : undefined}
			className={cn(timePickerPanelVariants({ state: context.state }), className)}
			{...props}>
			{children === undefined ? (
				<>
					<TimePickerColumns />
					<TimePickerFooter />
				</>
			) : (
				children
			)}
		</div>
	);
});
