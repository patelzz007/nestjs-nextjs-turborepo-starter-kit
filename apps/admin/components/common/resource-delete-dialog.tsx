"use client";

import { ADMIN_RESOURCE_DELETE_DIALOG_LABELS } from "@/lib/resource-delete-dialog-labels";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogMedia, AlertDialogTitle } from "@workspace/ui/components/alert-dialog";
import type { UiKitLabelsOverride } from "@workspace/ui/lib/labels/ui-kit-labels";
import { Trash2 } from "lucide-react";
import { useCallback, useRef, useState } from "react";

export interface ResourceDeleteRequest {
	readonly title: string;
	readonly description: string;
	readonly count?: number;
	readonly onConfirm: () => void | Promise<void>;
}

export interface UseResourceDeleteDialogResult {
	readonly requestDelete: (request: ResourceDeleteRequest) => Promise<void>;
	readonly resourceDeleteDialog: React.JSX.Element;
}

interface ResourceDeleteDialogContentProps {
	readonly request: ResourceDeleteRequest;
	readonly labels: UiKitLabelsOverride<"alertDialog">;
	readonly confirmLoading: boolean;
	readonly onConfirm: (request: ResourceDeleteRequest) => Promise<void>;
}

/** The confirmation for one pending request: what goes, how many, and the confirm that runs its delete. */
function ResourceDeleteDialogContent({ request, labels, confirmLoading, onConfirm }: ResourceDeleteDialogContentProps): React.JSX.Element {
	const handleConfirmClick = useCallback((): void => {
		void onConfirm(request);
	}, [onConfirm, request]);

	return (
		<AlertDialogContent
			severity="critical"
			align="start"
			actionOrder="cancel-first"
			labels={labels}
			confirmLoading={confirmLoading}
			{...(request.count !== undefined ? { count: request.count } : {})}
			onConfirm={handleConfirmClick}>
			<AlertDialogMedia severity="critical">
				<Trash2 aria-hidden="true" />
			</AlertDialogMedia>
			<AlertDialogTitle>{request.title}</AlertDialogTitle>
			<AlertDialogDescription>{request.description}</AlertDialogDescription>
		</AlertDialogContent>
	);
}

/**
 * A delete confirmation driven by `requestDelete`: the dialog is open exactly while a request is pending (it has no
 * trigger of its own), and the returned promise settles once the request is cancelled or its delete succeeds. A
 * delete that fails keeps it open to try again; it cannot be dismissed while a delete is running.
 */
export function useResourceDeleteDialog(labels: UiKitLabelsOverride<"alertDialog"> = ADMIN_RESOURCE_DELETE_DIALOG_LABELS): UseResourceDeleteDialogResult {
	const [confirmLoading, setConfirmLoading] = useState<boolean>(false);
	const [pending, setPending] = useState<ResourceDeleteRequest | null>(null);
	const resolveRef = useRef<(() => void) | null>(null);

	const finish = useCallback((): void => {
		resolveRef.current?.();
		resolveRef.current = null;
		setPending(null);
		setConfirmLoading(false);
	}, []);

	const requestDelete = useCallback((request: ResourceDeleteRequest): Promise<void> => {
		return new Promise((resolve) => {
			resolveRef.current = resolve;
			setPending(request);
		});
	}, []);

	// The dialog has no trigger, so its only open-change is a close (Cancel, Escape, the backdrop).
	const handleClose = useCallback((): void => {
		if (!confirmLoading) {
			finish();
		}
	}, [confirmLoading, finish]);

	const handleConfirm = useCallback(
		async (request: ResourceDeleteRequest): Promise<void> => {
			setConfirmLoading(true);
			try {
				await request.onConfirm();
				finish();
			} catch {
				setConfirmLoading(false);
			}
		},
		[finish],
	);

	const resourceDeleteDialog = (
		<AlertDialog open={pending !== null} onOpenChange={handleClose}>
			{pending === null ? null : <ResourceDeleteDialogContent request={pending} labels={labels} confirmLoading={confirmLoading} onConfirm={handleConfirm} />}
		</AlertDialog>
	);

	return { requestDelete, resourceDeleteDialog };
}
