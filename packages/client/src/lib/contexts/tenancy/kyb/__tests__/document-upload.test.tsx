// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MERCHANT_KYB_MAX_DOCUMENT_BYTES, MERCHANT_KYB_MAX_DOCUMENT_COUNT, MERCHANT_KYB_UPLOAD_POLICY } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { useCallback, useState, type JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MerchantKybDocumentUpload } from "../document-upload";
import { validateMerchantKybFile, type MerchantKybPendingDocument } from "../pending-document";

const DROP_ZONE = "Upload business registration documents";

function pdf(name: string): File {
	return new File(["%PDF-1.7"], name, { type: "application/pdf" });
}

function oversized(name: string): File {
	const file = pdf(name);
	Object.defineProperty(file, "size", { value: MERCHANT_KYB_MAX_DOCUMENT_BYTES + 1 });
	return file;
}

function documents(count: number): MerchantKybPendingDocument[] {
	return Array.from({ length: count }, (_unused: undefined, index: number) => validateMerchantKybFile(pdf(`doc-${String(index)}.pdf`)));
}

/** The upload, controlled by state the test reads back through `onChange`. */
function ControlledUpload({
	initial = [],
	onChange,
}: {
	readonly initial?: MerchantKybPendingDocument[];
	readonly onChange?: (documents: MerchantKybPendingDocument[]) => void;
}): JSX.Element {
	const [picked, setPicked] = useState<MerchantKybPendingDocument[]>(initial);
	const handleChange = useCallback(
		(next: MerchantKybPendingDocument[]): void => {
			setPicked(next);
			onChange?.(next);
		},
		[onChange],
	);
	return <MerchantKybDocumentUpload documents={picked} onChange={handleChange} />;
}

function renderUpload(element: JSX.Element): ReturnType<typeof render> {
	return render(<UiKitTestProviders>{element}</UiKitTestProviders>);
}

function fileInput(): HTMLInputElement {
	const input = document.querySelector<HTMLInputElement>('input[type="file"]');
	if (input === null) {
		throw new Error("No file input");
	}
	return input;
}

function pick(files: readonly File[]): void {
	fireEvent.change(fileInput(), { target: { files } });
}

function dropZone(): HTMLElement {
	return screen.getByRole("button", { name: DROP_ZONE });
}

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("MerchantKybDocumentUpload", () => {
	it("starts empty, counting the documents still allowed", () => {
		renderUpload(<ControlledUpload />);

		expect(screen.getByText("No documents added yet.")).toBeTruthy();
		expect(screen.getByText(`0 of ${String(MERCHANT_KYB_MAX_DOCUMENT_COUNT)} added`)).toBeTruthy();
		expect(screen.getByText(/Drag and drop files here or browse/u)).toBeTruthy();
	});

	it("adds the valid files it was given and names the first problem with the others", () => {
		const onChange = vi.fn<(documents: MerchantKybPendingDocument[]) => void>();
		renderUpload(<ControlledUpload onChange={onChange} />);

		pick([pdf("ssm.pdf"), new File(["x"], "virus.exe", { type: "application/x-msdownload" }), oversized("huge.pdf")]);

		expect(onChange.mock.lastCall?.at(0)?.map((document: MerchantKybPendingDocument) => document.fileName)).toEqual(["ssm.pdf"]);
		expect(screen.getByText("ssm.pdf")).toBeTruthy();
		expect(screen.getByText(MERCHANT_KYB_UPLOAD_POLICY.invalidMimeMessage)).toBeTruthy();
		expect(fileInput().value).toBe("");
	});

	it("shows the problem alone when no file could be added", () => {
		const onChange = vi.fn<(documents: MerchantKybPendingDocument[]) => void>();
		renderUpload(<ControlledUpload onChange={onChange} />);

		pick([oversized("a.pdf"), oversized("b.pdf")]);

		expect(onChange).not.toHaveBeenCalled();
		expect(screen.getAllByText(/^Each file must be \d+ MB or smaller\.$/u)).toHaveLength(1);
	});

	it("ignores a selection that picked nothing", () => {
		const onChange = vi.fn<(documents: MerchantKybPendingDocument[]) => void>();
		renderUpload(<ControlledUpload onChange={onChange} />);

		pick([]);

		expect(onChange).not.toHaveBeenCalled();
	});

	it("adds only as many files as there are slots left, saying how many more fit", () => {
		renderUpload(<ControlledUpload initial={documents(MERCHANT_KYB_MAX_DOCUMENT_COUNT - 2)} />);

		pick([pdf("x.pdf"), pdf("y.pdf"), pdf("z.pdf")]);

		expect(screen.getByText("Only 2 more documents can be added.")).toBeTruthy();
		expect(screen.getByText(/Maximum of \d+ documents reached/u)).toBeTruthy();
	});

	it("says one more fits in the singular", () => {
		renderUpload(<ControlledUpload initial={documents(MERCHANT_KYB_MAX_DOCUMENT_COUNT - 1)} />);

		pick([pdf("x.pdf"), pdf("y.pdf")]);

		expect(screen.getByText("Only 1 more document can be added.")).toBeTruthy();
	});

	it("refuses more files once full, and lets a removal make room again", () => {
		const onChange = vi.fn<(documents: MerchantKybPendingDocument[]) => void>();
		renderUpload(<ControlledUpload initial={documents(MERCHANT_KYB_MAX_DOCUMENT_COUNT)} onChange={onChange} />);

		expect(screen.queryByRole("button", { name: DROP_ZONE })).toBeNull();
		pick([pdf("late.pdf")]);
		expect(onChange).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: "Remove doc-0.pdf" }));

		expect(screen.queryByText("doc-0.pdf")).toBeNull();
		expect(dropZone()).toBeTruthy();
	});

	it("opens the file picker from the drop zone, the browse button, Enter and Space — not from other keys", () => {
		const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation((): void => undefined);
		renderUpload(<ControlledUpload />);

		fireEvent.click(dropZone());
		fireEvent.click(screen.getByRole("button", { name: "Browse files" }));
		fireEvent.keyDown(dropZone(), { key: "Enter" });
		fireEvent.keyDown(dropZone(), { key: " " });
		fireEvent.keyDown(dropZone(), { key: "a" });

		expect(click).toHaveBeenCalledTimes(4);
	});

	it("highlights a drag over the zone, through nested enter/leave pairs, and adds what is dropped", () => {
		renderUpload(<ControlledUpload />);

		fireEvent.dragEnter(dropZone());
		fireEvent.dragEnter(dropZone());
		expect(screen.getByText("Drop files to upload")).toBeTruthy();
		fireEvent.dragLeave(dropZone());
		expect(screen.getByText("Drop files to upload")).toBeTruthy();
		fireEvent.dragLeave(dropZone());
		expect(screen.getByText("Drag and drop documents here")).toBeTruthy();

		fireEvent.dragEnter(dropZone());
		fireEvent.dragOver(dropZone());
		fireEvent.drop(dropZone(), { dataTransfer: { files: [pdf("dropped.pdf")] } });

		expect(screen.getByText("Drag and drop documents here")).toBeTruthy();
		expect(screen.getByText("dropped.pdf")).toBeTruthy();
	});

	it("uses the caller's helper text and class", () => {
		const { container } = renderUpload(<MerchantKybDocumentUpload documents={[]} helperText="PDF only, please." className="mt-6" />);

		expect(screen.getByText("PDF only, please.")).toBeTruthy();
		expect(container.querySelector(".space-y-4.mt-6")).not.toBeNull();
	});

	describe("read-only", () => {
		it("lists the documents on file as links that open them, with no way to add or remove", () => {
			const onOpenDocument = vi.fn<(index: number) => void>();
			renderUpload(<MerchantKybDocumentUpload documents={documents(2)} readOnly onOpenDocument={onOpenDocument} />);

			fireEvent.click(screen.getByRole("button", { name: "doc-1.pdf" }));

			expect(onOpenDocument).toHaveBeenCalledWith(1);
			expect(document.querySelector('input[type="file"]')).toBeNull();
			expect(screen.queryByRole("button", { name: /^Remove/u })).toBeNull();
		});

		it("names the documents as text when they cannot be opened", () => {
			renderUpload(<MerchantKybDocumentUpload documents={documents(1)} readOnly />);

			expect(screen.queryByRole("button", { name: "doc-0.pdf" })).toBeNull();
			expect(screen.getByText("doc-0.pdf")).toBeTruthy();
		});

		it("says when no document is on file", () => {
			renderUpload(<MerchantKybDocumentUpload documents={[]} readOnly />);

			expect(screen.getByText("No documents on file.")).toBeTruthy();
		});
	});
});
