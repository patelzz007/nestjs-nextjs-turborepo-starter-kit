import { runtime, tables, type SystemOperationGroup } from "./definition";

/** The kanban context's RLS-bypassing operations: the bypass-only boards, read and written after the KANBAN_TASK check (A-11). */
export const KANBAN_SYSTEM_OPERATIONS = {
	"kanban.board.read": runtime(
		"Read the bypass-only kanban boards (columns, items, comments, attachments, checklists, links, watchers, history) with their people's names and the attached files, after the KANBAN_TASK permission check",
		tables(
			"KanbanPlanningColumn",
			"KanbanExecutionColumn",
			"KanbanTask",
			"KanbanTaskComment",
			"KanbanTaskAttachment",
			"KanbanChecklistItem",
			"KanbanTaskWatcher",
			"KanbanTaskLink",
			"KanbanTaskActivity",
			"User",
			"StoredFile",
		),
	),
	"kanban.board.write": runtime(
		"Create, edit, move or soft-delete kanban items (keyed from the level counters), reorder or limit columns, comment, attach a READY file the caller uploaded (row-locked), edit checklists, links and watchers, and record each change's history, under the board lock, after the KANBAN_TASK permission check",
		tables(
			"KanbanPlanningColumn",
			"KanbanExecutionColumn",
			"KanbanLevelCounter",
			"KanbanTask",
			"KanbanTaskComment",
			"KanbanTaskAttachment",
			"KanbanChecklistItem",
			"KanbanTaskWatcher",
			"KanbanTaskLink",
			"KanbanTaskActivity",
			"User",
			"StoredFile",
		),
	),
	"kanban.board.convert": runtime(
		"CLI only (pnpm db:kanban-convert): the one-off board conversion — key every item, split the shared columns into planning and execution columns, triage planning items, turn task checklists into subtask items — under the board lock, each stage recorded",
		tables(
			"KanbanColumn",
			"KanbanPlanningColumn",
			"KanbanExecutionColumn",
			"KanbanLevelCounter",
			"KanbanConversionStage",
			"KanbanTask",
			"KanbanChecklistItem",
			"KanbanTaskWatcher",
			"KanbanTaskActivity",
		),
	),
} satisfies SystemOperationGroup;
