"use client";

import { itemAt, KANBAN_COLUMN_TASK_LIMIT, LIST_SLOT_INDEX } from "@workspace/shared";
import { Button } from "@workspace/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { Input } from "@workspace/ui/components/input";
import * as React from "react";
import { z } from "zod";

/** A typed limit: blank clears it, otherwise a whole number of items the column can hold. */
const WipLimitInputSchema = z
	.string()
	.trim()
	.transform((text): number | null => (text.length === 0 ? null : Number(text)))
	.pipe(
		z
			.number()
			.int("Enter a whole number")
			.min(1, "At least 1")
			.max(KANBAN_COLUMN_TASK_LIMIT, `At most ${String(KANBAN_COLUMN_TASK_LIMIT)}`)
			.nullable(),
	);

export interface KanbanWipLimitTarget {
	readonly columnId: string;
	readonly title: string;
	readonly wipLimit: number | null;
	/** The column's version when the dialog opened: the save is refused if someone changed the column since. */
	readonly version: number;
}

/** Stands in for the issue of a refused limit (a refusal always carries at least one). */
const WHOLE_NUMBER_ISSUE = { message: "Enter a whole number" };

interface WipLimitFormProps {
	readonly target: KanbanWipLimitTarget;
	readonly isPending: boolean;
	readonly onSave: (target: KanbanWipLimitTarget, wipLimit: number | null) => void;
	readonly onClose: () => void;
}

/** The limit's input, starting from the column's current limit (remounted per column). */
function WipLimitForm({ target, isPending, onSave, onClose }: WipLimitFormProps): React.JSX.Element {
	const [text, setText] = React.useState(target.wipLimit === null ? "" : String(target.wipLimit));
	const [error, setError] = React.useState<string | null>(null);
	const handleChange = React.useCallback((event: React.ChangeEvent<HTMLInputElement>): void => {
		setText(event.target.value);
	}, []);
	const handleSubmit = React.useCallback(
		(event: React.SubmitEvent<HTMLFormElement>): void => {
			event.preventDefault();
			const parsed = WipLimitInputSchema.safeParse(text);
			if (!parsed.success) {
				setError(itemAt(parsed.error.issues, LIST_SLOT_INDEX.first, WHOLE_NUMBER_ISSUE).message);
				return;
			}
			onSave(target, parsed.data);
		},
		[onSave, target, text],
	);
	return (
		<form noValidate className="space-y-4" onSubmit={handleSubmit}>
			<div className="space-y-1.5">
				<Input
					id="kanban-wip-limit"
					label="Most items in the column"
					inputMode="numeric"
					value={text}
					aria-invalid={error !== null}
					onChange={handleChange}
					placeholder="No limit"
				/>
				{error === null ? null : (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				)}
			</div>
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onClose}>
					Cancel
				</Button>
				<Button type="submit" disabled={isPending}>
					{isPending ? "Saving…" : "Save limit"}
				</Button>
			</DialogFooter>
		</form>
	);
}

export interface KanbanWipLimitDialogProps {
	/** The column being limited; `null` keeps the dialog closed. */
	readonly target: KanbanWipLimitTarget | null;
	readonly isPending: boolean;
	readonly onSave: (target: KanbanWipLimitTarget, wipLimit: number | null) => void;
	readonly onClose: () => void;
}

/** "Set WIP limit": a soft limit the column header warns about; blank removes it. */
export function KanbanWipLimitDialog({ target, isPending, onSave, onClose }: KanbanWipLimitDialogProps): React.JSX.Element {
	// No trigger: the dialog opens from `target`, so a change of open is only ever a close.
	return (
		<Dialog open={target !== null} onOpenChange={onClose}>
			<DialogContent className="sm:max-w-sm">
				<DialogHeader>
					<DialogTitle>WIP limit for {target?.title ?? "the column"}</DialogTitle>
					<DialogDescription>The column warns once it holds more items. Leave blank for no limit.</DialogDescription>
				</DialogHeader>
				{target === null ? null : <WipLimitForm key={target.columnId} target={target} isPending={isPending} onSave={onSave} onClose={onClose} />}
			</DialogContent>
		</Dialog>
	);
}
