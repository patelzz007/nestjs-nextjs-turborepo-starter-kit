// How the board words its history and its columns: every activity kind, every field an update can change (with the
// values the API stores for it, and values it no longer recognises), and each column's stage or state.
import { KanbanPlanningStageSchema, KanbanTeamSchema, KanbanWorkStateSchema, type KanbanActivity, type KanbanColumnStatus } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import {
	childCountOf,
	columnIsInProgress,
	columnStatusLabel,
	describeActivity,
	KANBAN_PLANNING_STAGE_LABEL,
	KANBAN_TEAM_DISPLAY,
	KANBAN_WORK_STATE_LABEL,
} from "../kanban-display";
import { task } from "./kanban-fixtures";

type ActivityRow = Pick<KanbanActivity, "kind" | "field" | "from" | "to">;

/** A team the API stores, and how the board names it. */
const [FIRST_TEAM = "PLATFORM"] = KanbanTeamSchema.options;
/** A stored timestamp (a start or due date), in epoch milliseconds as text. */
const STORED_DAY = String(Date.UTC(2026, 10, 23));

const SENTENCES: readonly [string, ActivityRow, string][] = [
	["a creation without a column", { kind: "CREATED", field: null, from: null, to: null }, "created this"],
	["a move from a column that no longer exists", { kind: "MOVED", field: null, from: null, to: "Review" }, "moved this from another column to Review"],
	["an attachment", { kind: "ATTACHED", field: null, from: null, to: "spec.pdf" }, "attached spec.pdf"],
	["a removed attachment", { kind: "DETACHED", field: null, from: null, to: "spec.pdf" }, "removed the attachment spec.pdf"],
	["a link of a kind it no longer knows", { kind: "LINKED", field: null, from: "DUPLICATES", to: "Schema" }, "linked this as related to Schema"],
	["a removed link", { kind: "UNLINKED", field: null, from: null, to: "Schema" }, "removed the link to Schema"],
	["a removed link to an item since deleted", { kind: "UNLINKED", field: null, from: null, to: null }, "removed the link to an item"],
	["a reopened step", { kind: "UNCHECKED", field: "STEPS", from: null, to: "Deploy" }, "reopened “Deploy”"],
	["an update that names no field", { kind: "UPDATED", field: null, from: "red", to: "blue" }, "updated this"],
	["a new title", { kind: "UPDATED", field: "TITLE", from: "Old", to: "New" }, "changed the title from Old to New"],
	["a priority it no longer knows", { kind: "UPDATED", field: "PRIORITY", from: "LOW", to: "BLOCKER" }, "changed the priority from Low to BLOCKER"],
	["a new team", { kind: "UPDATED", field: "TEAM", from: null, to: FIRST_TEAM }, `changed the team from none to ${KANBAN_TEAM_DISPLAY[FIRST_TEAM].label}`],
	["a team it no longer knows", { kind: "UPDATED", field: "TEAM", from: "LEGACY", to: null }, "changed the team from LEGACY to none"],
	["a due date that is not a timestamp", { kind: "UPDATED", field: "DUE", from: "soon", to: null }, "changed the due date from soon to none"],
	["the progress", { kind: "UPDATED", field: "PROGRESS", from: "10", to: "40" }, "changed the progress from 10% to 40%"],
	["one subtask", { kind: "UPDATED", field: "SUBTASKS", from: "0", to: "1" }, "changed the subtasks from 0 rows to 1 row"],
	["the acceptance criteria", { kind: "UPDATED", field: "ACCEPTANCE_CRITERIA", from: "2", to: "3" }, "changed the acceptance criteria from 2 rows to 3 rows"],
	["the assignee", { kind: "UPDATED", field: "ASSIGNEE", from: "Ada", to: "Grace" }, "changed the assignee from Ada to Grace"],
	["the parent", { kind: "UPDATED", field: "PARENT", from: "Epic A", to: "Epic B" }, "changed the parent from Epic A to Epic B"],
	["the labels", { kind: "UPDATED", field: "LABELS", from: "ui", to: "ui, api" }, "changed the labels from ui to ui, api"],
];

describe("describeActivity", () => {
	it.each(SENTENCES)("words %s", (_case: string, row: ActivityRow, sentence: string): void => {
		expect(describeActivity(row)).toBe(sentence);
	});

	it("words a start or due date as a date, not as the stored number", () => {
		const dateFields: readonly ActivityRow["field"][] = ["START", "DUE"];
		for (const field of dateFields) {
			const sentence = describeActivity({ kind: "UPDATED", field, from: null, to: STORED_DAY });

			expect(sentence).toMatch(/^changed the (?:start|due) date from none to \S/u);
			expect(sentence).not.toContain(STORED_DAY);
		}
	});
});

describe("column status", () => {
	it("names a planning column by its stage and an execution column by its state", () => {
		for (const stage of KanbanPlanningStageSchema.options) {
			const column: KanbanColumnStatus = { board: "PLANNING", stage };
			expect(columnStatusLabel(column)).toBe(KANBAN_PLANNING_STAGE_LABEL[stage]);
			expect(columnIsInProgress(column)).toBe(false);
		}
		for (const state of KanbanWorkStateSchema.options) {
			const column: KanbanColumnStatus = { board: "EXECUTION", state };
			expect(columnStatusLabel(column)).toBe(KANBAN_WORK_STATE_LABEL[state]);
			expect(columnIsInProgress(column)).toBe(state === "IN_PROGRESS");
		}
	});
});

describe("childCountOf", () => {
	it("counts a single step in the singular", () => {
		expect(childCountOf(task({ id: "one-step", type: "SUBTASK", steps: { done: 0, total: 1 } }))).toEqual({ count: 1, label: "1 step" });
	});
});
