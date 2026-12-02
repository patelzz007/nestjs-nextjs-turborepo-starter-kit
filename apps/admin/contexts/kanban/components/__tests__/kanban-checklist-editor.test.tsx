// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { KANBAN_ACCEPTANCE_CRITERIA_LIMIT, KANBAN_STEP_LIMIT, type KanbanPerson } from "@workspace/shared";
import { chooseOption } from "@workspace/ui/testing/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { KanbanCriteriaEditor, KanbanStepEditor } from "@/contexts/kanban/components/kanban-checklist-editor";
import type { KanbanCriterionRowValues, KanbanStepRowValues } from "@/contexts/kanban/lib/kanban-task-form";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

const CAROL: KanbanPerson = { id: "0199d0c0-0000-7000-8000-000000000001", name: "Carol White" };

function step(key: string, title: string, depth = 0, fields: Partial<KanbanStepRowValues> = {}): KanbanStepRowValues {
	return { key, id: "", title, depth, isDone: false, assigneeId: "", ...fields };
}

function criterion(key: string, title: string, fields: Partial<KanbanCriterionRowValues> = {}): KanbanCriterionRowValues {
	return { key, id: "", title, isDone: false, ...fields };
}

/** Holds the rows as the task form does, and shows them as `title@depth` for the assertions. */
function StepHarness({ initial }: { readonly initial: readonly KanbanStepRowValues[] }): React.JSX.Element {
	const [rows, setRows] = React.useState<readonly KanbanStepRowValues[]>(initial);
	const handleChange = React.useCallback((next: KanbanStepRowValues[]): void => {
		setRows(next);
	}, []);
	return (
		<>
			<KanbanStepEditor rows={rows} onChange={handleChange} people={[CAROL]} />
			<pre data-testid="steps">{rows.map((row) => `${row.title}@${String(row.depth)}${row.isDone ? "✓" : ""}${row.assigneeId === "" ? "" : "+"}`).join("|")}</pre>
		</>
	);
}

function CriteriaHarness({ initial }: { readonly initial: readonly KanbanCriterionRowValues[] }): React.JSX.Element {
	const [rows, setRows] = React.useState<readonly KanbanCriterionRowValues[]>(initial);
	const handleChange = React.useCallback((next: KanbanCriterionRowValues[]): void => {
		setRows(next);
	}, []);
	return (
		<>
			<KanbanCriteriaEditor rows={rows} onChange={handleChange} />
			<pre data-testid="criteria">{rows.map((row) => `${row.title}${row.isDone ? "✓" : ""}`).join("|")}</pre>
		</>
	);
}

function shown(testId: string): string {
	return screen.getByTestId(testId).textContent;
}

afterEach((): void => {
	cleanup();
});

describe("KanbanStepEditor", () => {
	installJsdomUiShims();

	it("says there are no steps yet, and adds one", () => {
		render(<StepHarness initial={[]} />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("No steps yet. Break the subtask down into the steps it takes.")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Add step" }));
		fireEvent.change(screen.getByLabelText("Sub-subtask 1 title"), { target: { value: "Draft the copy" } });

		expect(shown("steps")).toBe("Draft the copy@0");
	});

	it("ticks, assigns, indents, outdents and adds steps beneath one another", async () => {
		render(<StepHarness initial={[step("a", "Design"), step("b", "Build")]} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("checkbox", { name: "Design done" }));
		await chooseOption("Design assignee", "Carol White");
		fireEvent.click(screen.getByRole("button", { name: "Indent Build" }));
		expect(shown("steps")).toBe("Design@0✓+|Build@1");
		// A step can only be one level below the one above it, and no deeper than the outline allows.
		expect(screen.getByRole("button", { name: "Indent Build" }).hasAttribute("disabled")).toBe(true);
		expect(screen.getByRole("button", { name: "Add a step under Build" }).hasAttribute("disabled")).toBe(true);

		fireEvent.click(screen.getByRole("button", { name: "Add a step under Design" }));
		expect(shown("steps")).toBe("Design@0✓+|@1|Build@1");
		fireEvent.click(screen.getByRole("button", { name: "Outdent Build" }));
		expect(shown("steps")).toBe("Design@0✓+|@1|Build@0");
	});

	// Regression: the first step read `rows.at(-1)` — the last step — as the one above it, so it offered Indent
	// whenever the last step was indented.
	it("never offers to indent the first step", () => {
		render(<StepHarness initial={[step("a", "Design"), step("b", "Review", 1)]} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("button", { name: "Indent Design" }).hasAttribute("disabled")).toBe(true);
	});

	it("reorders and removes steps, keeping the outline valid", () => {
		render(<StepHarness initial={[step("a", "Design"), step("b", "Review", 1), step("c", "Build")]} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("button", { name: "Move Design up" }).hasAttribute("disabled")).toBe(true);
		expect(screen.getByRole("button", { name: "Move Build down" }).hasAttribute("disabled")).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "Move Build up" }));
		expect(shown("steps")).toBe("Design@0|Build@0|Review@1");
		fireEvent.click(screen.getByRole("button", { name: "Move Design down" }));
		fireEvent.click(screen.getByRole("button", { name: "Remove Review" }));

		expect(shown("steps")).toBe("Build@0|Design@0");
	});

	it("names an untitled step by its place, and stops adding at the limit", () => {
		const full = Array.from({ length: KANBAN_STEP_LIMIT }, (_unused, position): KanbanStepRowValues => step(`s${String(position)}`, ""));
		render(<StepHarness initial={full} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("checkbox", { name: "Sub-subtask 1 done" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Add step" }).hasAttribute("disabled")).toBe(true);
		expect(screen.getByRole("button", { name: "Add a step under Sub-subtask 1" }).hasAttribute("disabled")).toBe(true);
	});
});

describe("KanbanCriteriaEditor", () => {
	it("says there are no criteria yet, and adds, ticks and words one", () => {
		render(<CriteriaHarness initial={[]} />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("No acceptance criteria yet. Say what must be true for this to be done.")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Add criterion" }));
		fireEvent.change(screen.getByLabelText("Criterion 1"), { target: { value: "Cards move between columns" } });
		fireEvent.click(screen.getByRole("checkbox", { name: "Cards move between columns met" }));

		expect(shown("criteria")).toBe("Cards move between columns✓");
	});

	it("reorders and removes criteria, naming an untitled one by its place", () => {
		render(<CriteriaHarness initial={[criterion("a", "First"), criterion("b", ""), criterion("c", "Third", { isDone: true })]} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Move Criterion 2 down" }));
		expect(shown("criteria")).toBe("First|Third✓|");
		fireEvent.click(screen.getByRole("button", { name: "Move Third up" }));
		fireEvent.click(screen.getByRole("button", { name: "Remove First" }));

		expect(shown("criteria")).toBe("Third✓|");
		expect(screen.getByRole("button", { name: "Move Third up" }).hasAttribute("disabled")).toBe(true);
	});

	it("rewords one criterion and leaves the others as they are", () => {
		render(<CriteriaHarness initial={[criterion("a", "First"), criterion("b", "Second")]} />, { wrapper: UiKitTestProviders });

		fireEvent.change(screen.getByLabelText("Criterion 2"), { target: { value: "Second, reworded" } });

		expect(shown("criteria")).toBe("First|Second, reworded");
	});

	it("stops adding at the limit", () => {
		const full = Array.from({ length: KANBAN_ACCEPTANCE_CRITERIA_LIMIT }, (_unused, position): KanbanCriterionRowValues =>
			criterion(`c${String(position)}`, `Rule ${String(position)}`),
		);
		render(<CriteriaHarness initial={full} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("button", { name: "Add criterion" }).hasAttribute("disabled")).toBe(true);
	});
});
