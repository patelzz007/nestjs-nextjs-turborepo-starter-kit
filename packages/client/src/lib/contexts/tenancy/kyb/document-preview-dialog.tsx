"use client";

import { PDF_MEDIA_TYPE, type DocumentMimeType } from "@workspace/shared";
import { Button } from "@workspace/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { PdfViewer, type PdfViewerSource } from "@workspace/ui/components/pdf-viewer";
import * as React from "react";

import { triggerBrowserDownload } from "../../../storage/browser-download";
import { openExternalDocument } from "./document-utils";

export interface MerchantKybDocumentPreviewState {
	readonly fileName: string;
	readonly mimeType: DocumentMimeType;
	readonly viewUrl: string;
	readonly downloadUrl: string;
}

export interface MerchantKybDocumentPreviewDialogProps {
	readonly preview: MerchantKybDocumentPreviewState | null;
	readonly onClose: () => void;
}

/** A PDF preview as the kit's `PdfViewer` shows it; `null` for an image or no preview. */
function pdfViewerSource(preview: MerchantKybDocumentPreviewState | null): PdfViewerSource | null {
	if (preview?.mimeType !== PDF_MEDIA_TYPE) {
		return null;
	}
	return { kind: "url", url: preview.viewUrl, downloadUrl: preview.downloadUrl, fileName: preview.fileName };
}

/** An image preview's footer actions (a PDF's live in the viewer's own toolbar). */
function ImagePreviewActions({ preview }: { readonly preview: MerchantKybDocumentPreviewState }): React.JSX.Element {
	const handleDownload = React.useCallback((): void => {
		triggerBrowserDownload(preview.downloadUrl, preview.fileName);
	}, [preview]);
	const handleViewSource = React.useCallback((): void => {
		openExternalDocument(preview.viewUrl);
	}, [preview]);
	return (
		<>
			<Button type="button" variant="outline" onClick={handleViewSource}>
				View source
			</Button>
			<Button type="button" onClick={handleDownload}>
				Download
			</Button>
		</>
	);
}

export function MerchantKybDocumentPreviewDialog({ preview, onClose }: MerchantKybDocumentPreviewDialogProps): React.JSX.Element {
	const open = preview !== null;
	const pdfSource = React.useMemo((): PdfViewerSource | null => pdfViewerSource(preview), [preview]);

	const handleOpenChange = React.useCallback(
		// The dialog has no trigger (the parent opens it through `open`), so it only ever reports closing.
		(): void => {
			onClose();
		},
		[onClose],
	);

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent className="flex max-h-[min(90vh,900px)] w-full max-w-4xl flex-col gap-4 sm:max-w-4xl">
				<DialogHeader>
					<DialogTitle className="truncate pe-8">{preview?.fileName ?? "Document preview"}</DialogTitle>
				</DialogHeader>
				{pdfSource !== null ? (
					// The viewer's own toolbar carries the new-tab and download actions.
					<PdfViewer source={pdfSource} className="h-[min(70vh,720px)]" />
				) : preview !== null ? (
					<div className="min-h-0 flex-1 overflow-hidden rounded-lg border bg-muted/30">
						{/* Every accepted KYB type other than PDF is an image (`DocumentMimeType`), so this is the only other view. */}
						<div className="flex h-[min(70vh,720px)] w-full items-center justify-center overflow-auto p-4">
							<img src={preview.viewUrl} alt={preview.fileName} className="max-h-full max-w-full object-contain" />
						</div>
					</div>
				) : null}
				<DialogFooter className="gap-2 sm:gap-0">
					<Button type="button" variant="outline" onClick={onClose}>
						Close
					</Button>
					{preview !== null && pdfSource === null ? <ImagePreviewActions preview={preview} /> : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
