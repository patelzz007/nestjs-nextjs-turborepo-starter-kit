// @vitest-environment jsdom
// The task form's own fields: a date that a button clears, and a story's estimate where "Not estimated" means none.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { chooseOption } from "@workspace/ui/testing/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { KanbanDateField, KanbanStoryPointsField } from "../kanban-form-fields";

afterEach((): void => {
	cleanup();
});

describe("KanbanDateField", () => {
	it("clears a set date from its button, and offers no clearing without one", () => {
		const onChange = vi.fn<(value: string) => void>();
		render(<KanbanDateField id="due" label="Due" value="2026-12-01" onChange={onChange} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Clear" }));
		expect(onChange).toHaveBeenCalledWith("");
		cleanup();

		render(<KanbanDateField id="due" label="Due" value="" onChange={onChange} />, { wrapper: UiKitTestProviders });
		expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
	});
});

describe("KanbanStoryPointsField", () => {
	it("hands back the picked estimate, and none for Not estimated", async () => {
		const onChange = vi.fn<(value: string) => void>();
		// A story estimated at 8: picking another estimate, then none.
		render(<KanbanStoryPointsField id="points" value="8" onChange={onChange} />, { wrapper: UiKitTestProviders });

		await chooseOption("Story points", "5 points");
		expect(onChange).toHaveBeenLastCalledWith("5");

		await chooseOption("Story points", "Not estimated");
		expect(onChange).toHaveBeenLastCalledWith("");
	});
});
