"use client";

import { ApiError } from "@workspace/client/lib/api/api-request";
import { ApiDownloadError } from "@workspace/client/lib/api/download";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { FieldError } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Select, SelectContent, SelectItem, type SelectOption, SelectTrigger, SelectValue } from "@workspace/ui/components/select";
import { Switch } from "@workspace/ui/components/switch";
import { Textarea } from "@workspace/ui/components/textarea";
import * as React from "react";

// ============================================
// components/common/form-fields.tsx - the admin's controlled form fields
// ============================================
// Data-agnostic, controlled field components for TanStack Form render props:
// a form passes `field.state.value`, `field.handleChange`, `field.handleBlur`
// and `field.state.meta.errors`, and never builds an inline handler. Every
// admin form (catalog, invites, permission checker) composes these, so a
// field's markup, labelling and error display are defined once.

/** One validation message of a form field (TanStack Form's Standard Schema issues). */
export type FormFieldError = { readonly message?: string } | undefined;

interface FieldShellProps {
	readonly errors: readonly FormFieldError[];
	/** The control, carrying its own floating label. */
	readonly children: React.ReactNode;
}

/** A field's control with its validation messages under it. */
function FieldShell({ errors, children }: FieldShellProps): React.JSX.Element {
	return (
		<div className="space-y-1.5">
			{children}
			<FieldError errors={[...errors]} />
		</div>
	);
}

export interface TextFieldProps {
	readonly id: string;
	readonly label: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	/** A form field's touch tracking; a plain search or paste box leaves it out. */
	readonly onBlur?: (() => void) | undefined;
	/** The field's validation messages; a field the form does not validate leaves it out. */
	readonly errors?: readonly FormFieldError[];
	readonly type?: "text" | "email" | "url" | "password";
	readonly inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
	readonly multiline?: boolean;
	readonly placeholder?: string;
}

/** Labelled, controlled text input (or textarea) with its validation messages. The label floats: it rests in the empty box and rises onto its border. */
export function TextField({ id, label, value, onChange, onBlur, errors = [], type = "text", inputMode, multiline = false, placeholder }: TextFieldProps): React.JSX.Element {
	const isInvalid = errors.length > 0;
	const handleChange = React.useCallback(
		(event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
			onChange(event.target.value);
		},
		[onChange],
	);
	return (
		<FieldShell errors={errors}>
			{multiline ? (
				<Textarea id={id} label={label} value={value} placeholder={placeholder} aria-invalid={isInvalid} onBlur={onBlur} onChange={handleChange} />
			) : (
				<Input
					id={id}
					label={label}
					type={type}
					value={value}
					inputMode={inputMode}
					placeholder={placeholder}
					aria-invalid={isInvalid}
					onBlur={onBlur}
					onChange={handleChange}
				/>
			)}
		</FieldShell>
	);
}

export interface OptionSelectFieldProps<TOption extends string> {
	readonly id: string;
	readonly label: string;
	readonly value: TOption;
	/** The closed set to choose from — pass a shared enum's `Schema.options`, never a hand-copied list. */
	readonly options: readonly TOption[];
	readonly onChange: (value: TOption) => void;
	/** Display text of an option; the option itself when omitted. */
	readonly labelOf?: (option: TOption) => string;
	readonly errors?: readonly FormFieldError[];
}

function identityLabel(option: string): string {
	return option;
}

/** Labelled select over a closed set of string options; a value outside `options` is ignored, never forwarded. */
export function OptionSelectField<TOption extends string>({
	id,
	label,
	value,
	options,
	onChange,
	labelOf = identityLabel,
	errors = [],
}: OptionSelectFieldProps<TOption>): React.JSX.Element {
	const handleValueChange = React.useCallback(
		(next: string | null): void => {
			// Hands back the typed option the value names; a value that names none (a cleared select) changes nothing.
			for (const option of options) {
				if (option === next) {
					onChange(option);
				}
			}
		},
		[onChange, options],
	);
	// One `{ value, label }` list feeds both the Root's `items` (the trigger's
	// label) and the rendered options, so the two can never disagree.
	const selectOptions = React.useMemo(
		(): readonly SelectOption<TOption>[] => options.map((option): SelectOption<TOption> => ({ value: option, label: labelOf(option) })),
		[labelOf, options],
	);
	return (
		<FieldShell errors={errors}>
			<Select items={selectOptions} value={value} onValueChange={handleValueChange}>
				<SelectTrigger id={id} label={label} className="w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{selectOptions.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</FieldShell>
	);
}

export interface SwitchFieldProps {
	readonly id: string;
	readonly label: string;
	readonly checked: boolean;
	readonly onChange: (checked: boolean) => void;
}

/** Labelled, controlled switch. */
export function SwitchField({ id, label, checked, onChange }: SwitchFieldProps): React.JSX.Element {
	return (
		<div className="flex items-center gap-3">
			<Switch id={id} checked={checked} onCheckedChange={onChange} />
			<Label htmlFor={id}>{label}</Label>
		</div>
	);
}

export interface CheckboxGroupFieldProps<TOption extends string> {
	readonly id: string;
	readonly label: string;
	readonly value: readonly TOption[];
	readonly options: readonly TOption[];
	readonly onChange: (value: TOption[]) => void;
	readonly labelOf?: (option: TOption) => string;
	readonly errors?: readonly FormFieldError[];
}

/** One option of a {@link CheckboxGroupField}. */
function CheckboxOption<TOption extends string>({
	option,
	label,
	checked,
	onToggle,
}: {
	readonly option: TOption;
	readonly label: string;
	readonly checked: boolean;
	readonly onToggle: (option: TOption, checked: boolean) => void;
}): React.JSX.Element {
	const handleChange = React.useCallback(
		(next: boolean): void => {
			onToggle(option, next);
		},
		[onToggle, option],
	);
	return (
		<label className="flex items-center gap-2 text-sm">
			<Checkbox checked={checked} onCheckedChange={handleChange} />
			{label}
		</label>
	);
}

/** A labelled group of checkboxes choosing any of a closed set of options, kept in the options' order. */
export function CheckboxGroupField<TOption extends string>({
	id,
	label,
	value,
	options,
	onChange,
	labelOf = identityLabel,
	errors = [],
}: CheckboxGroupFieldProps<TOption>): React.JSX.Element {
	const handleToggle = React.useCallback(
		(option: TOption, checked: boolean): void => {
			onChange(options.filter((candidate) => (candidate === option ? checked : value.includes(candidate))));
		},
		[onChange, options, value],
	);
	return (
		<fieldset id={id} className="space-y-2" aria-invalid={errors.length > 0}>
			<legend className="text-sm font-medium">{label}</legend>
			<div className="flex flex-col gap-2">
				{options.map((option): React.JSX.Element => (
					<CheckboxOption key={option} option={option} label={labelOf(option)} checked={value.includes(option)} onToggle={handleToggle} />
				))}
			</div>
			<FieldError errors={[...errors]} />
		</fieldset>
	);
}

/**
 * Ends a submit that failed. The form library has already marked it unsuccessful and rethrown. An API failure has
 * already been shown to the person by its mutation's `onError` (every admin mutation has one: lib/api/mutation-error.ts),
 * so it stops here. Anything else is a defect, raised again so it still surfaces.
 */
export function settleFailedSubmit(error: Error): void {
	if (error instanceof ApiError || error instanceof ApiDownloadError) {
		return;
	}
	queueMicrotask((): void => {
		throw error;
	});
}

/**
 * A `<form onSubmit>` handler that suppresses the browser submission and
 * hands control to the form library (`form.handleSubmit`). A submit that fails
 * goes to `settleFailedSubmit`, never into the void as an unhandled rejection.
 */
export function useFormSubmitHandler(submit: () => Promise<void>): (event: React.SubmitEvent<HTMLFormElement>) => void {
	return React.useCallback(
		(event: React.SubmitEvent<HTMLFormElement>): void => {
			event.preventDefault();
			submit().catch(settleFailedSubmit);
		},
		[submit],
	);
}
