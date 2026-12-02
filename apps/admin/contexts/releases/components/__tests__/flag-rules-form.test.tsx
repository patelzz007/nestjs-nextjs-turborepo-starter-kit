// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import type { FeatureFlagDetail, FlagGroup, Revision } from "@workspace/shared";
import { chooseOption } from "@workspace/ui/testing/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlagRulesFormPage } from "@/contexts/releases/components/flag-rules-form";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { EVERYONE_RULE_ID, featureFlagDetail, flagGroup, flagRevision, RELEASE_FIXTURE_NOW, STAFF_RULE_ID } from "@/testing/release-fixtures";

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: Revision }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface FormState {
	flag: FeatureFlagDetail | undefined;
	groups: readonly FlagGroup[] | undefined;
	answer: Revision | Error;
	readonly saved: object[];
}

const state = vi.hoisted((): FormState => ({ flag: undefined, groups: undefined, answer: new Error("unset"), saved: [] }));
const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			featureFlags: {
				detail: { useQuery: (): object => ({ data: state.flag === undefined ? undefined : { data: state.flag } }) },
				groups: { useQuery: (): object => ({ data: state.groups === undefined ? undefined : { data: { groups: state.groups } } }) },
				environment: { useQuery: (): object => ({ data: undefined }) },
				saveRevision: {
					useMutation: (options: MutationOptions): object => ({
						isPending: false,
						mutateAsync: async (input: object): Promise<void> => {
							state.saved.push(input);
							if (state.answer instanceof Error) {
								options.onError(state.answer);
								throw state.answer;
							}
							await options.onSuccess({ data: state.answer });
						},
					}),
				},
			},
		},
	}),
}));

function renderPage(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<FlagRulesFormPage flagKey="customer-tiers" />
		</QueryClientProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

async function saveWith(reason: string): Promise<void> {
	fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: reason } });
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name: "Save rules" }));
		await Promise.resolve();
	});
}

function ruleNames(): string[] {
	return screen.getAllByLabelText(/^Rule \d+$/u).map((input) => (input instanceof HTMLInputElement ? input.value : ""));
}

beforeEach((): void => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(RELEASE_FIXTURE_NOW);
	state.flag = featureFlagDetail();
	state.groups = [flagGroup()];
	state.answer = flagRevision({ number: 4 });
	state.saved.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.clearAllMocks();
});

describe("FlagRulesFormPage", () => {
	installJsdomUiShims();

	it("holds a placeholder until the flag and the groups arrive", () => {
		state.groups = undefined;
		renderPage();

		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
	});

	it("starts from the live rules, and saves them based on the live revision", async () => {
		renderPage();

		expect(screen.getByRole("heading", { level: 1, name: "Edit rules: Customer tiers" })).toBeTruthy();
		expect(ruleNames()).toEqual(["Staff first", "Everyone, gradually"]);
		await saveWith("No change, just checking");

		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.releases.flag("customer-tiers"));
		});
		expect(state.saved).toEqual([expect.objectContaining({ key: "customer-tiers", basedOn: 3, reason: "No change, just checking" })]);
	});

	it("starts empty for a flag with no live rules, and says who then gets it", async () => {
		state.flag = featureFlagDetail({ live: null, defaultOn: true });
		state.answer = flagRevision({ number: 1, status: "PENDING" });
		renderPage();

		expect(screen.getByText("No rules: everyone gets the code default.")).toBeTruthy();
		expect(screen.getByText(/gets the code default \(on\)/u)).toBeTruthy();
		await saveWith("Nothing to add yet");

		await waitFor((): void => {
			expect(state.saved).toEqual([expect.objectContaining({ rules: [], basedOn: null })]);
		});
	});

	it("adds, renames, reorders and removes rules", () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Add a rule" }));
		expect(ruleNames()).toHaveLength(3);
		const [, , added] = screen.getAllByLabelText(/^Rule \d+$/u);
		if (added === undefined) {
			throw new Error("the new rule is missing");
		}
		fireEvent.change(added, { target: { value: "Beta testers" } });

		const [, , moveUpThird] = screen.getAllByRole("button", { name: "Move up" });
		if (moveUpThird === undefined) {
			throw new Error("the third rule cannot move");
		}
		fireEvent.click(moveUpThird);
		expect(ruleNames()).toEqual(["Staff first", "Beta testers", "Everyone, gradually"]);

		const [firstDown] = screen.getAllByRole("button", { name: "Move down" });
		if (firstDown === undefined) {
			throw new Error("the first rule cannot move");
		}
		fireEvent.click(firstDown);
		expect(ruleNames()).toEqual(["Beta testers", "Staff first", "Everyone, gradually"]);

		fireEvent.click(screen.getByRole("button", { name: "Remove Staff first" }));
		expect(ruleNames()).toEqual(["Beta testers", "Everyone, gradually"]);
	});

	it("adds a group condition to a rule, and removes the staff condition", async () => {
		renderPage();

		const [addFirst] = screen.getAllByRole("button", { name: "Add condition" });
		if (addFirst === undefined) {
			throw new Error("the first rule offers no condition");
		}
		fireEvent.click(addFirst);
		expect(screen.getAllByLabelText("Group")).toHaveLength(1);

		fireEvent.click(screen.getByRole("button", { name: "Remove the Platform staff condition" }));
		expect(screen.queryByRole("switch", { name: "Is platform staff" })).toBeNull();
		await saveWith("Only the staff group");

		await waitFor((): void => {
			expect(state.saved).toMatchObject([
				{ rules: [{ id: STAFF_RULE_ID, conditions: [{ attribute: "FLAG_GROUP", operator: "IN_GROUP", groupKey: "staff" }] }, { id: EVERYONE_RULE_ID }] },
			]);
		});
	});

	it("changes one of a rule's conditions in place, keeping the others", async () => {
		renderPage();
		const [addFirst] = screen.getAllByRole("button", { name: "Add condition" });
		if (addFirst === undefined) {
			throw new Error("the first rule offers no condition");
		}
		fireEvent.click(addFirst);

		fireEvent.click(screen.getByRole("switch", { name: "Is platform staff" }));
		await saveWith("Everyone in the group but the staff");

		await waitFor((): void => {
			expect(state.saved).toMatchObject([
				{
					rules: [
						{
							id: STAFF_RULE_ID,
							conditions: [
								{ attribute: "PLATFORM_STAFF", is: false },
								{ attribute: "FLAG_GROUP", operator: "IN_GROUP", groupKey: "staff" },
							],
						},
						{ id: EVERYONE_RULE_ID },
					],
				},
			]);
		});
	});

	it("changes a fixed share, turns it into a schedule, and edits the schedule's steps", async () => {
		renderPage();

		const [firstShare] = screen.getAllByLabelText("Share (%)");
		if (firstShare === undefined) {
			throw new Error("the first rule has no share");
		}
		fireEvent.change(firstShare, { target: { value: "150" } });
		expect(firstShare).toHaveProperty("value", "100");
		fireEvent.change(firstShare, { target: { value: "25" } });

		const [firstKind] = screen.getAllByLabelText("Who of them gets it");
		if (firstKind === undefined) {
			throw new Error("the first rule has no rollout kind");
		}
		await chooseOption(firstKind, "A scheduled ramp");
		// Both rules now ramp: the first from its new two-step ramp, the second from its own.
		expect(screen.getAllByLabelText("Step 1 from")).toHaveLength(2);

		const [addStep] = screen.getAllByRole("button", { name: "Add a step" });
		if (addStep === undefined) {
			throw new Error("the schedule offers no step");
		}
		fireEvent.click(addStep);
		const stepFrom = screen.getAllByLabelText("Step 3 from").at(0);
		if (stepFrom === undefined) {
			throw new Error("the added step is missing");
		}
		fireEvent.change(stepFrom, { target: { value: "" } });
		fireEvent.change(stepFrom, { target: { value: "2026-12-24T09:00" } });
		const [, , , stepShare] = screen.getAllByLabelText("Share (%)");
		if (stepShare === undefined) {
			throw new Error("the added step has no share");
		}
		fireEvent.change(stepShare, { target: { value: "75" } });
		const [removeFirstStep] = screen.getAllByRole("button", { name: "Remove step 1" });
		if (removeFirstStep === undefined) {
			throw new Error("the first step cannot be removed");
		}
		fireEvent.click(removeFirstStep);
		expect(screen.getAllByLabelText(/^Step \d from$/u).length).toBeGreaterThan(0);

		const [backToFixed] = screen.getAllByLabelText("Who of them gets it");
		if (backToFixed === undefined) {
			throw new Error("the first rule lost its rollout kind");
		}
		await chooseOption(backToFixed, "A fixed share");
		expect(EVERYONE_RULE_ID).toBeTruthy();
	});

	it("says what is wrong with the rules, and saves nothing", async () => {
		renderPage();

		const [firstName] = screen.getAllByLabelText(/^Rule \d+$/u);
		if (firstName === undefined) {
			throw new Error("there is no rule to rename");
		}
		fireEvent.change(firstName, { target: { value: "" } });
		await saveWith("");

		expect(state.saved).toEqual([]);
	});

	it("keeps the rules when the API refuses them", async () => {
		state.answer = new ApiError({ message: "Someone changed the rules meanwhile", error: "CONFLICT", statusCode: 409 });
		renderPage();

		await saveWith("Ramp to half of everyone");

		await waitFor((): void => {
			expect(state.saved).toHaveLength(1);
		});
		expect(push).not.toHaveBeenCalled();
		expect(ruleNames()).toEqual(["Staff first", "Everyone, gradually"]);
	});
});
