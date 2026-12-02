// @vitest-environment jsdom
// Cell editing's write and history paths, through the hook. With no `editing` an edit writes nothing. An edit saved
// through a promise joins the history once it resolves. Undo with nothing to undo does nothing; undo of a row that has
// gone drops the step without writing; an undo that fails to save puts the history back.
import { act, renderHook, waitFor } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { describe, expect, it, vi } from "vitest";

import type { TableEngineCellsChangeDetails } from "../../table-engine/table-engine";
import type { DataTableCellEdit, DataTableEditing } from "../props";
import { useCellEditing } from "../use-cell-editing";

interface Invoice {
	readonly id: string;
	readonly customer: string;
}

const AISHA: Invoice = { id: "inv-1", customer: "Aisha" };
const LABELS = UI_KIT_LABELS_EN.dataTable;

function getRowId(invoice: Invoice): string {
	return invoice.id;
}

function columnTitle(columnId: string): string {
	return columnId;
}

function rename(to: string): TableEngineCellsChangeDetails<Invoice> {
	return { source: "edit", changes: [{ rowId: AISHA.id, columnId: "customer", row: AISHA, previousValue: AISHA.customer, value: to }], rejected: [] };
}

function renderEditing(
	editing: DataTableEditing<Invoice> | undefined,
	data: readonly Invoice[] = [AISHA],
): ReturnType<typeof renderHook<ReturnType<typeof useCellEditing<Invoice>>, { readonly data: readonly Invoice[] }>> {
	return renderHook(({ data: rows }: { readonly data: readonly Invoice[] }) => useCellEditing<Invoice>({ editing, data: rows, getRowId, columnTitle, labels: LABELS }), {
		initialProps: { data },
	});
}

describe("useCellEditing", () => {
	it("writes nothing without editing", (): void => {
		const { result } = renderEditing(undefined);
		act((): void => {
			result.current.handleCellsChange(rename("Ben"));
		});

		expect(result.current.canUndo).toBe(false);
	});

	it("adds an edit saved through a promise to the history once it resolves", async (): Promise<void> => {
		const onCellEdit = vi.fn<(edit: DataTableCellEdit<Invoice>) => Promise<void>>().mockResolvedValue(undefined);
		const { result } = renderEditing({ onCellEdit, history: true });
		act((): void => {
			result.current.handleCellsChange(rename("Ben"));
		});
		expect(result.current.getCellStatus?.(AISHA, "customer")).toBeDefined();

		await waitFor((): void => {
			expect(result.current.canUndo).toBe(true);
		});
		expect(result.current.getCellStatus?.(AISHA, "customer")).toBeUndefined();
	});

	it("does nothing to undo, drops a step whose row is gone, and puts the history back after a failed undo", async (): Promise<void> => {
		const onCellEdit = vi.fn<(edit: DataTableCellEdit<Invoice>) => Promise<void> | undefined>().mockReturnValue(undefined);
		const { result, rerender } = renderEditing({ onCellEdit, history: true });
		act((): void => {
			result.current.undo();
		});
		expect(onCellEdit).not.toHaveBeenCalled();

		act((): void => {
			result.current.handleCellsChange(rename("Ben"));
		});
		expect(result.current.canUndo).toBe(true);

		// The row was deleted: the step goes, and nothing is written for it.
		rerender({ data: [] });
		act((): void => {
			result.current.undo();
		});
		expect(onCellEdit).toHaveBeenCalledTimes(1);
		expect(result.current.canUndo).toBe(false);

		// Back with the row: an edit, then an undo the server refuses.
		rerender({ data: [AISHA] });
		act((): void => {
			result.current.handleCellsChange(rename("Cleo"));
		});
		onCellEdit.mockRejectedValueOnce(new Error("Conflict"));
		act((): void => {
			result.current.undo();
		});
		await waitFor((): void => {
			expect(result.current.canUndo).toBe(true);
		});
		expect(result.current.announcement).not.toBe("");
	});
});
