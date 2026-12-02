"use client";

import type { KanbanTask } from "@workspace/shared";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog";
import * as React from "react";

import { kanbanChildNoun } from "../lib/kanban-display";
import { KanbanLevelChip } from "./kanban-task-badges";

/** An item moving into a done column while work under it is still open. */
export interface KanbanFinishWarning {
	readonly task: KanbanTask;
	/** What the move finishes it as: Delivered on the planning board, Done on the execution board. */
	readonly finish: "Delivered" | "Done";
	/** Children not done yet. */
	readonly open: number;
}

/** The warning a move into a done column raises, or `null` when nothing under the item is still open. */
export function finishWarningFor(task: KanbanTask, finish: KanbanFinishWarning["finish"]): KanbanFinishWarning | null {
	const open = task.rollup.children.total - task.rollup.children.done;
	return open > 0 ? { task, finish, open } : null;
}

/** A move held back by the warning: the warning, plus whatever the caller needs to send the move once confirmed. */
export interface KanbanPendingFinish {
	readonly warning: KanbanFinishWarning;
}

export interface KanbanFinishWarningDialogProps<TPending extends KanbanPendingFinish> {
	/** The held-back move; `null` keeps the dialog closed. */
	readonly pending: TPending | null;
	/** "Mark done": handed the move it confirms. */
	readonly onConfirm: (pending: TPending) => void;
	readonly onCancel: () => void;
}

/** The confirm button, holding the move it confirms. */
function ConfirmFinishAction<TPending extends KanbanPendingFinish>({
	pending,
	onConfirm,
}: {
	readonly pending: TPending;
	readonly onConfirm: (pending: TPending) => void;
}): React.JSX.Element {
	const confirm = React.useCallback((): void => {
		onConfirm(pending);
	}, [onConfirm, pending]);
	return <AlertDialogAction onClick={confirm}>Mark {pending.warning.finish.toLowerCase()}</AlertDialogAction>;
}

/**
 * "FEATURE-12 still has 2 open stories": marking an item Done (or a planning
 * item Delivered) with work open under it is allowed — the team may be closing
 * it out on purpose — but never by accident.
 */
export function KanbanFinishWarningDialog<TPending extends KanbanPendingFinish>({
	pending,
	onConfirm,
	onCancel,
}: KanbanFinishWarningDialogProps<TPending>): React.JSX.Element {
	const warning = pending?.warning ?? null;
	// The dialog has no trigger: it opens from `pending`, so a change of open is only ever a close.
	return (
		<AlertDialog open={pending !== null} onOpenChange={onCancel}>
			<AlertDialogContent className="sm:max-w-md">
				<AlertDialogHeader>
					<AlertDialogTitle>Mark it {warning?.finish.toLowerCase() ?? "done"} with work still open?</AlertDialogTitle>
					<AlertDialogDescription render={<div />} className="flex flex-col gap-2">
						{warning === null ? null : (
							<>
								<span className="flex min-w-0 items-center gap-2 text-foreground">
									<KanbanLevelChip type={warning.task.type} itemKey={warning.task.key} />
									<span className="truncate">{warning.task.title}</span>
								</span>
								<span>
									It still has {String(warning.open)} open {kanbanChildNoun(warning.task.type, warning.open)}. They stay open where they are.
								</span>
							</>
						)}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep it open</AlertDialogCancel>
					{pending === null ? null : <ConfirmFinishAction pending={pending} onConfirm={onConfirm} />}
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
