"use client";

// The time picker's action row: Now, Clear and OK (plan F-09: split from components/time-picker.tsx).
//
// **Design:** each action is one small component over the context (Single Responsibility); a custom footer composes
// them or calls `useTimePicker()` instead (Open/Closed). The handlers read the latest context through a ref, so the
// buttons get stable props.

import type { BaseUIEvent } from "@base-ui/react/types";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/core/utils";
import * as React from "react";

import { LIST_SELECTOR, pickNow, SurfaceContext, useTimePickerContext, type TimePickerContextValue } from "./time-picker-context";

export type TimePickerFooterProps = React.ComponentPropsWithoutRef<"div">;

export type TimePickerActionProps = React.ComponentPropsWithoutRef<typeof Button>;

/** The latest context in a ref, for stable handlers. */
function useLatestContext(part: string): { readonly context: TimePickerContextValue; readonly contextRef: React.RefObject<TimePickerContextValue> } {
	const context = useTimePickerContext(part);
	const contextRef = React.useRef(context);
	React.useLayoutEffect((): void => {
		contextRef.current = context;
	});
	return { context, contextRef };
}

/** Sets the current time, floored to the steps and moved inside the bounds. */
export const TimePickerNow = React.forwardRef<HTMLElement, TimePickerActionProps>(function TimePickerNow(
	{ variant = "ghost", size = "sm", onClick, children, ...props },
	ref,
): React.JSX.Element {
	const { context, contextRef } = useLatestContext("TimePickerNow");
	const handleClick = React.useCallback(
		(event: BaseUIEvent<React.MouseEvent<HTMLButtonElement>>): void => {
			onClick?.(event);
			if (!event.defaultPrevented) {
				pickNow(contextRef.current);
			}
		},
		[onClick, contextRef],
	);
	return (
		<Button ref={ref} type="button" variant={variant} size={size} disabled={context.disabled || context.readOnly} data-slot="time-picker-now" onClick={handleClick} {...props}>
			{children === undefined ? context.i18n.labels.now : children}
		</Button>
	);
});

/** Empties the value, then hands focus to the first column. */
export const TimePickerClear = React.forwardRef<HTMLElement, TimePickerActionProps>(function TimePickerClear(
	{ variant = "ghost", size = "sm", className, onClick, children, ...props },
	ref,
): React.JSX.Element {
	const { context, contextRef } = useLatestContext("TimePickerClear");
	const handleClick = React.useCallback(
		(event: BaseUIEvent<React.MouseEvent<HTMLButtonElement>>): void => {
			onClick?.(event);
			if (event.defaultPrevented) {
				return;
			}
			contextRef.current.select(null);
			contextRef.current.getColumns()?.querySelector<HTMLElement>(LIST_SELECTOR)?.focus({ preventScroll: true });
		},
		[onClick, contextRef],
	);
	return (
		<Button
			ref={ref}
			type="button"
			variant={variant}
			size={size}
			disabled={context.disabled || context.readOnly}
			data-slot="time-picker-clear"
			className={cn("text-muted-foreground", className)}
			onClick={handleClick}
			{...props}>
			{children === undefined ? context.i18n.labels.clear : children}
		</Button>
	);
});

/** Commits a pending draft and closes the popover. */
export const TimePickerConfirm = React.forwardRef<HTMLElement, TimePickerActionProps>(function TimePickerConfirm(
	{ variant, size = "sm", onClick, children, ...props },
	ref,
): React.JSX.Element {
	const { context, contextRef } = useLatestContext("TimePickerConfirm");
	const handleClick = React.useCallback(
		(event: BaseUIEvent<React.MouseEvent<HTMLButtonElement>>): void => {
			onClick?.(event);
			if (!event.defaultPrevented) {
				contextRef.current.confirm();
			}
		},
		[onClick, contextRef],
	);
	return (
		<Button
			ref={ref}
			type="button"
			variant={variant ?? (context.requireConfirm ? "default" : "secondary")}
			size={size}
			disabled={context.disabled}
			data-slot="time-picker-confirm"
			onClick={handleClick}
			{...props}>
			{children === undefined ? context.i18n.labels.confirm : children}
		</Button>
	);
});

/** The action row. Without children: Now and Clear, plus OK in a popover or under `requireConfirm`. */
export const TimePickerFooter = React.forwardRef<HTMLDivElement, TimePickerFooterProps>(function TimePickerFooter({ className, children, ...props }, ref): React.JSX.Element {
	const context = useTimePickerContext("TimePickerFooter");
	const popup = React.useContext(SurfaceContext) === "popup";
	return (
		<div ref={ref} data-slot="time-picker-footer" className={cn("flex items-center justify-between gap-2 border-t p-1.5", className)} {...props}>
			{children === undefined ? (
				<>
					<TimePickerNow />
					<TimePickerClear />
					{popup || context.requireConfirm ? <TimePickerConfirm /> : null}
				</>
			) : (
				children
			)}
		</div>
	);
});
