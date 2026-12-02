// @vitest-environment jsdom
// The kanban pickers: the item picker offers the matching items of the asked levels (never the item being edited, and
// nothing while the first search is out); the assignee select puts "Unassigned" first, keeps a current assignee
// who is no longer assignable, and hands back "" for nobody.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { KanbanPerson } from "@workspace/shared";
import { chooseOption } from "@workspace/ui/testing/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { KanbanAssigneeSelect, KanbanItemPicker } from "../kanban-pickers";

interface ItemRow {
	readonly id: string;
	readonly title: string;
}

/** What the item search answers: its rows, or nothing yet (`undefined`). */
const search = vi.hoisted((): { rows: readonly ItemRow[] | undefined } => ({ rows: undefined }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			kanban: {
				items: {
					useQuery: (): object => ({ isLoading: false, isError: false, data: search.rows === undefined ? undefined : { data: search.rows } }),
				},
			},
		},
	}),
}));

const THIS_STORY: ItemRow = { id: "0199d0c0-0000-7000-8000-0000000000d1", title: "Ship the board" };
const OTHER_STORY: ItemRow = { id: "0199d0c0-0000-7000-8000-0000000000d2", title: "Refund a card" };

const ANA: KanbanPerson = { id: "0199d0c0-0000-7000-8000-0000000000e1", name: "Ana Ruiz" };
const BEN: KanbanPerson = { id: "0199d0c0-0000-7000-8000-0000000000e2", name: "Ben Ito" };

afterEach((): void => {
	cleanup();
	search.rows = undefined;
});

function openPicker(): void {
	act((): void => {
		fireEvent.keyDown(screen.getByPlaceholderText("Search stories…"), { key: "ArrowDown" });
	});
}

describe("KanbanItemPicker", () => {
	installJsdomUiShims();

	it("offers the matching items, never the one being edited", () => {
		search.rows = [THIS_STORY, OTHER_STORY];
		render(<KanbanItemPicker id="parent" value="" onChange={vi.fn()} types={["STORY"]} excludeId={THIS_STORY.id} placeholder="Search stories…" />, {
			wrapper: UiKitTestProviders,
		});
		openPicker();

		expect(screen.getByRole("option", { name: "Refund a card" })).toBeTruthy();
		expect(screen.queryByRole("option", { name: "Ship the board" })).toBeNull();
	});

	it("offers nothing while the first search has not answered", () => {
		render(<KanbanItemPicker id="parent" value="" onChange={vi.fn()} types={["STORY"]} placeholder="Search stories…" />, { wrapper: UiKitTestProviders });
		openPicker();

		expect(screen.queryByRole("option")).toBeNull();
	});
});

describe("KanbanAssigneeSelect", () => {
	installJsdomUiShims();

	it("hands back nobody for Unassigned, and a person's id for a person", async () => {
		const onChange = vi.fn<(value: string) => void>();
		render(<KanbanAssigneeSelect id="assignee" value={ANA.id} onChange={onChange} people={[ANA, BEN]} ariaLabel="Assignee" />, { wrapper: UiKitTestProviders });

		await chooseOption("Assignee", "Unassigned");
		expect(onChange).toHaveBeenLastCalledWith("");

		await chooseOption("Assignee", "Ben Ito");
		expect(onChange).toHaveBeenLastCalledWith(BEN.id);
	});

	it("keeps a current assignee who can no longer be assigned, so the select still names them", async () => {
		const formerColleague: KanbanPerson = { id: "0199d0c0-0000-7000-8000-0000000000e9", name: "Cy Moss" };
		render(<KanbanAssigneeSelect id="assignee" value={formerColleague.id} onChange={vi.fn()} people={[ANA]} current={formerColleague} ariaLabel="Assignee" />, {
			wrapper: UiKitTestProviders,
		});

		expect(screen.getByLabelText("Assignee").textContent).toContain("Cy Moss");
		await chooseOption("Assignee", "Ana Ruiz");
		expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Unassigned", "Cy Moss", "Ana Ruiz"]);
	});
});
