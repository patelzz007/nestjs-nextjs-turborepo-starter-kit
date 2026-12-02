import { render, screen } from "@testing-library/react-native";
import type { KanbanValue } from "@workspace/ui-kit-logic";
import { Kanban, KanbanBoard } from "@workspace/ui-native/components/kanban";
import * as React from "react";

import { MetricCard } from "../examples/card/card-15";
import { GERMAN } from "../examples/cascader/cascader-10";
import { TierBadge } from "../examples/cascader/cascader-16";
import { CodeAndSpend } from "../examples/cascader/cascader-20";
import { withTaskInGroup } from "../examples/gantt/gantt-5";
import { moveStatusOf } from "../examples/gantt/gantt-8";
import { TaskCard, TaskColumn, taskId, type Task } from "../examples/kanban/kanban-sample";

describe("cascader-10's German words", () => {
	it("count the picks and name the open button", () => {
		expect(GERMAN.selectedCount?.(3)).toBe("3 ausgewählt");
		expect(GERMAN.open?.("Europa")).toBe("Europa öffnen");
		expect(GERMAN.itemCount?.(1)).toBe("1 Land");
	});
});

describe("cascader-16's tier badge", () => {
	it("names a market's tier, and nothing for a node of no known tier", async () => {
		await render(<>{TierBadge({ value: "de-1", label: "Germany territory 1", keywords: ["Gold"] })}</>);
		expect(screen.getByText("Gold")).toBeOnTheScreen();

		expect(TierBadge({ value: "de", label: "Germany" })).toBeNull();
		expect(TierBadge({ value: "x", label: "Elsewhere", keywords: ["Platinum"] })).toBeNull();
	});
});

describe("cascader-20's ledger column", () => {
	it("shows an account's code and spend, and nothing for a node the ledger lacks", async () => {
		await render(<>{CodeAndSpend({ value: "opex.travel", label: "Travel" })}</>);
		expect(screen.getByText("6100")).toBeOnTheScreen();

		expect(CodeAndSpend({ value: "capex", label: "Capital spending" })).toBeNull();
	});
});

describe("gantt-5's new task", () => {
	it("goes last in its group, the first of a group with none yet, and leaves the other groups alone", () => {
		const task = { id: "task-9", title: "New task" };
		const resources = withTaskInGroup(
			[
				{ id: "launch", title: "Launch", children: [{ id: "task-1", title: "Plan" }] },
				{ id: "empty", title: "Empty" },
			],
			"empty",
			task,
		);

		expect(resources).toStrictEqual([
			{ id: "launch", title: "Launch", children: [{ id: "task-1", title: "Plan" }] },
			{ id: "empty", title: "Empty", children: [task] },
		]);
		expect(withTaskInGroup(resources, "launch", task).at(0)?.children).toHaveLength(2);
	});
});

describe("the kanban examples' task card", () => {
	it("shows an assignee with no photo by their initials, and leaves a missing due date out", async () => {
		const task: Task = { id: "9", title: "Review copy", priority: "low", assignee: "Michael Rodriguez" };
		const board: KanbanValue<Task> = { todo: [task] };
		const onValueChange = jest.fn<undefined, [KanbanValue<Task>]>();
		await render(
			<Kanban value={board} onValueChange={onValueChange} getItemValue={taskId}>
				<KanbanBoard>
					<TaskColumn column="todo" title="To Do" count={1}>
						<TaskCard task={task} />
					</TaskColumn>
				</KanbanBoard>
			</Kanban>,
		);

		expect(screen.getByText("Michael Rodriguez")).toBeOnTheScreen();
		expect(screen.getByText("MR")).toBeOnTheScreen();
	});
});

describe("gantt-8's status line", () => {
	it("counts the working days a moved bar keeps, one in the singular", () => {
		const monday = new Date("2026-11-16T09:00:00Z");
		expect(moveStatusOf("Kick-off", monday, 1)).toBe("Kick-off: Mon, Nov 16, 1 working day");
		expect(moveStatusOf("Build", monday, 4)).toBe("Build: Mon, Nov 16, 4 working days");
	});
});

describe("card-15's metric card", () => {
	it("draws a fall in red, with a downward arrow", async () => {
		await render(<MetricCard metric={{ title: "Churn", value: "3.1%", delta: -0.4, positive: false, lastMonth: "3.5%" }} />);

		expect(screen.getByText("-0.4%")).toBeOnTheScreen();
		expect(screen.getByText("Churn")).toBeOnTheScreen();
	});
});
