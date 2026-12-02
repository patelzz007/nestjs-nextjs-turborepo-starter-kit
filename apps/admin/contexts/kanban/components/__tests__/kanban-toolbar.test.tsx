// @vitest-environment jsdom
// The board's toolbar on its own (it is controlled: the page owns every value): the board switch (warming a board
// before it is opened), the view switch, the swimlanes menu with "Show subtasks" and "Reset to default", the search,
// the filter menu (each filter set and cleared), the sort, and the split "Add …" button with its CSV import and
// templates. The Hierarchy view hides what does not apply to a tree.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { KANBAN_TASK_TEMPLATES } from "../../lib/kanban-task-form";
import { KanbanToolbar, type KanbanToolbarProps } from "../kanban-toolbar";

/** The toolbar with every callback a spy and the execution board's defaults; `fields` change what one test needs. */
function toolbarProps(fields: Partial<KanbanToolbarProps> = {}): KanbanToolbarProps {
	return {
		board: "execution",
		onBoardChange: vi.fn(),
		onBoardWarm: vi.fn(),
		view: "board",
		onViewChange: vi.fn(),
		lanes: "none",
		laneTypes: ["EPIC", "FEATURE", "STORY"],
		onLanesChange: vi.fn(),
		lanesSource: "default",
		showSubtasks: false,
		onShowSubtasksChange: vi.fn(),
		onResetGrouping: vi.fn(),
		search: "",
		onSearchChange: vi.fn(),
		priority: undefined,
		onPriorityChange: vi.fn(),
		team: undefined,
		onTeamChange: vi.fn(),
		type: undefined,
		types: ["STORY", "TASK", "SUBTASK"],
		onTypeChange: vi.fn(),
		sort: "manual",
		onSortChange: vi.fn(),
		canCreateTasks: true,
		addLabel: "Add story",
		templates: KANBAN_TASK_TEMPLATES,
		onAddTask: vi.fn(),
		onAddFromTemplate: vi.fn(),
		onImportCsv: vi.fn(),
		...fields,
	};
}

function renderToolbar(props: KanbanToolbarProps): void {
	render(<KanbanToolbar {...props} />, { wrapper: ClientTestProviders });
}

/** Opens the menu behind `trigger`, then picks the item named `item` from it. */
function choose(trigger: RegExp, item: string): void {
	fireEvent.click(screen.getByRole("button", { name: trigger }));
	fireEvent.click(screen.getByRole("menuitemradio", { name: item }));
}

describe("KanbanToolbar", () => {
	installJsdomUiShims();

	afterEach((): void => {
		cleanup();
	});

	it("switches the board, warming a board as the pointer or focus reaches its tab", () => {
		const props = toolbarProps();
		renderToolbar(props);

		const planning = screen.getByRole("tab", { name: /Planning/u });
		fireEvent.pointerEnter(planning);
		act((): void => {
			planning.focus();
		});
		fireEvent.click(planning);

		expect(props.onBoardWarm).toHaveBeenCalledWith("planning");
		expect(props.onBoardChange).toHaveBeenCalledWith("planning");
	});

	it("switches boards without warming one when nothing asks for it", () => {
		const props = toolbarProps({ onBoardWarm: undefined });
		renderToolbar(props);

		const planning = screen.getByRole("tab", { name: /Planning/u });
		fireEvent.pointerEnter(planning);
		fireEvent.click(planning);

		expect(props.onBoardChange).toHaveBeenCalledWith("planning");
	});

	it("switches the view", () => {
		const props = toolbarProps();
		renderToolbar(props);

		fireEvent.click(screen.getByRole("tab", { name: /Table/u }));

		expect(props.onViewChange).toHaveBeenCalledWith("table");
	});

	it("groups the board into swimlanes, shows subtasks, and resets both once either was chosen", () => {
		const props = toolbarProps({ lanes: "feature", lanesSource: "preference", showSubtasks: true });
		renderToolbar(props);

		choose(/Group: Feature/u, "Epic");
		expect(props.onLanesChange).toHaveBeenCalledWith("epic");

		fireEvent.click(screen.getByRole("button", { name: /Group: Feature/u }));
		fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Show subtasks" }));
		expect(props.onShowSubtasksChange).toHaveBeenCalledWith(false, expect.anything());

		fireEvent.click(screen.getByRole("button", { name: /Group: Feature/u }));
		fireEvent.click(screen.getByRole("menuitem", { name: /Reset to default/u }));
		expect(props.onResetGrouping).toHaveBeenCalledOnce();
	});

	it("keeps Reset to default off at the board's defaults, and explains lanes narrowed to one feature", () => {
		renderToolbar(toolbarProps({ showSubtasks: undefined, onShowSubtasksChange: undefined }));
		fireEvent.click(screen.getByRole("button", { name: /Group by/u }));
		expect(screen.getByRole("menuitem", { name: /Reset to default/u }).getAttribute("aria-disabled")).toBe("true");
		expect(screen.queryByRole("menuitemcheckbox", { name: "Show subtasks" })).toBeNull();
		cleanup();

		renderToolbar(toolbarProps({ lanes: "story", lanesSource: "narrowed" }));
		fireEvent.click(screen.getByRole("button", { name: /Group: Story/u }));
		expect(screen.getByText("One feature is shown, so its stories are the lanes.")).toBeTruthy();
	});

	it("searches as the reader types", () => {
		const props = toolbarProps();
		renderToolbar(props);

		fireEvent.change(screen.getByRole("searchbox", { name: "Search items" }), { target: { value: "drag" } });

		expect(props.onSearchChange).toHaveBeenCalledWith("drag");
	});

	it("sets each filter and clears it again, counting the active ones on the button", () => {
		const props = toolbarProps();
		renderToolbar(props);

		choose(/^Filter/u, "Tasks");
		choose(/^Filter/u, "High");
		choose(/^Filter/u, "QA");
		expect(props.onTypeChange).toHaveBeenCalledWith("TASK");
		expect(props.onPriorityChange).toHaveBeenCalledWith("HIGH");
		expect(props.onTeamChange).toHaveBeenCalledWith("QA");
		cleanup();

		const filtered = toolbarProps({ type: "TASK", priority: "HIGH", team: "QA" });
		renderToolbar(filtered);
		expect(screen.getByRole("button", { name: /^Filter\s*3$/u })).toBeTruthy();
		choose(/^Filter/u, "Any type");
		choose(/^Filter/u, "Any priority");
		choose(/^Filter/u, "Any team");
		expect(filtered.onTypeChange).toHaveBeenCalledWith(undefined);
		expect(filtered.onPriorityChange).toHaveBeenCalledWith(undefined);
		expect(filtered.onTeamChange).toHaveBeenCalledWith(undefined);
	});

	it("orders the cards", () => {
		const props = toolbarProps();
		renderToolbar(props);

		choose(/^Sort/u, "Due date");

		expect(props.onSortChange).toHaveBeenCalledWith("due");
	});

	it("adds an item, imports a CSV, or starts from a template", () => {
		const props = toolbarProps();
		renderToolbar(props);

		fireEvent.click(screen.getByRole("button", { name: /Add story/u }));
		expect(props.onAddTask).toHaveBeenCalledOnce();

		fireEvent.click(screen.getByRole("button", { name: "Open add menu" }));
		fireEvent.click(screen.getByRole("menuitem", { name: /Import CSV/u }));
		expect(props.onImportCsv).toHaveBeenCalledOnce();

		fireEvent.click(screen.getByRole("button", { name: "Open add menu" }));
		fireEvent.click(screen.getByRole("menuitem", { name: /Add from template/u }));
		const [firstTemplate] = KANBAN_TASK_TEMPLATES;
		if (firstTemplate === undefined) {
			throw new Error("The board ships no templates");
		}
		fireEvent.click(screen.getByRole("menuitem", { name: firstTemplate.label }));
		expect(props.onAddFromTemplate).toHaveBeenCalledWith(firstTemplate.key);
	});

	it("hides the board switch and the sort in the Hierarchy view, the swimlanes off the board, and Add for a reader", () => {
		renderToolbar(toolbarProps({ view: "hierarchy", canCreateTasks: false }));

		expect(screen.queryByRole("tablist", { name: "Board" })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Sort/u })).toBeNull();
		expect(screen.queryByRole("button", { name: /Group by/u })).toBeNull();
		expect(screen.queryByRole("button", { name: /Add story/u })).toBeNull();
	});
});
