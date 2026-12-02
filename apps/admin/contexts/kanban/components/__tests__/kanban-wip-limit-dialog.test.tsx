// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { KANBAN_COLUMN_TASK_LIMIT } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { KanbanWipLimitDialog, type KanbanWipLimitTarget } from "@/contexts/kanban/components/kanban-wip-limit-dialog";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { TODO_COLUMN } from "@/testing/kanban-test-fixtures";

const TODO: KanbanWipLimitTarget = { columnId: TODO_COLUMN.id, title: "To Do", wipLimit: 3, version: 1 };

const onSave = vi.fn<(target: KanbanWipLimitTarget, wipLimit: number | null) => void>();
const onClose = vi.fn<() => void>();

function renderDialog(target: KanbanWipLimitTarget | null, isPending = false): void {
	render(<KanbanWipLimitDialog target={target} isPending={isPending} onSave={onSave} onClose={onClose} />, { wrapper: UiKitTestProviders });
}

function setLimit(text: string): void {
	fireEvent.change(screen.getByLabelText("Most items in the column"), { target: { value: text } });
	fireEvent.click(screen.getByRole("button", { name: "Save limit" }));
}

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("KanbanWipLimitDialog", () => {
	installJsdomUiShims();

	it("stays closed without a column", () => {
		renderDialog(null);

		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("starts from the column's limit and saves a new one", () => {
		renderDialog(TODO);

		expect(screen.getByRole("dialog").textContent).toContain("WIP limit for To Do");
		expect(screen.getByLabelText("Most items in the column")).toHaveProperty("value", "3");
		setLimit(" 5 ");

		expect(onSave).toHaveBeenCalledWith(TODO, 5);
	});

	it("clears the limit when left blank, starting blank for a column with none", () => {
		renderDialog({ ...TODO, wipLimit: null });

		expect(screen.getByLabelText("Most items in the column")).toHaveProperty("value", "");
		setLimit("");

		expect(onSave).toHaveBeenCalledWith({ ...TODO, wipLimit: null }, null);
	});

	it.each([
		["2.5", "Enter a whole number"],
		["0", "At least 1"],
		[String(KANBAN_COLUMN_TASK_LIMIT + 1), `At most ${String(KANBAN_COLUMN_TASK_LIMIT)}`],
	])("refuses %s, saying why", (text, message) => {
		renderDialog(TODO);

		setLimit(text);

		expect(screen.getByRole("alert").textContent).toBe(message);
		expect(screen.getByLabelText("Most items in the column").getAttribute("aria-invalid")).toBe("true");
		expect(onSave).not.toHaveBeenCalled();
	});

	it("refuses text that is no number", () => {
		renderDialog(TODO);

		setLimit("many");

		expect(screen.getByRole("alert").textContent).not.toBe("");
		expect(onSave).not.toHaveBeenCalled();
	});

	it("shows the save in flight, and closes on Cancel or Escape", () => {
		renderDialog(TODO, true);

		expect(screen.getByRole("button", { name: "Saving…" }).hasAttribute("disabled")).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

		expect(onClose).toHaveBeenCalledTimes(2);
	});
});
