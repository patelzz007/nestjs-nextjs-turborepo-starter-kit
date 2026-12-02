// @vitest-environment jsdom
// The contract questionnaire judges its answers together: a region you manage on the Starter plan is sent back to the
// plan question with the reason, and Start over after a good submit clears the summary and reopens the first question.
import { fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { describe, expect, it } from "vitest";

import { Questionnaire6Example } from "@/components/component-showcase/examples/questionnaire/questionnaire-6";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

const PLAN_CONFLICT = "A region you manage is available on Enterprise. Pick another plan, or change the region.";

function answer(choice: string): void {
	fireEvent.click(screen.getByRole("radio", { name: new RegExp(`^${choice}`, "u") }));
}

function next(): void {
	fireEvent.click(screen.getByRole("button", { name: "Next" }));
}

function submit(): void {
	fireEvent.click(screen.getByRole("button", { name: "Request the agreement" }));
}

describe("Questionnaire 6, the plan rule across two questions", (): void => {
	installJsdomUiShims();

	it("sends a managed region on Starter back to the plan, then submits once the plan allows it", (): void => {
		render(<Questionnaire6Example />, { wrapper: UiKitTestProviders });

		answer("A region you manage");
		next();
		answer("Starter");
		next();
		answer("Our legal team");
		submit();

		expect(screen.getByText(PLAN_CONFLICT)).toBeTruthy();
		expect(screen.getByRole("radio", { name: /^Enterprise/u })).toBeTruthy();

		answer("Enterprise");
		next();
		submit();

		expect(screen.queryByText(PLAN_CONFLICT)).toBeNull();
		expect(screen.getByText(/Enterprise/u)).toBeTruthy();
	});
});
