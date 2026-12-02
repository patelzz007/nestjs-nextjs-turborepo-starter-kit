// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { chooseOption } from "@workspace/ui/testing/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OverridesCard, type OverrideInput } from "@/contexts/releases/components/overrides-card";
import { RevisionHistoryCard } from "@/contexts/releases/components/revision-cards";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { flagOverride, flagRevision, GRACE_USER_ID } from "@/testing/release-fixtures";

const LOCATION_ID = "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1a09";

const { subjectsQuery } = vi.hoisted(() => ({ subjectsQuery: vi.fn<(input: object) => void>() }));
/** Whether the subject search has answered yet. */
const subjectSearch = vi.hoisted((): { answered: boolean } => ({ answered: true }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			featureFlags: {
				subjects: {
					useQuery: (input: { readonly unit: string }): object => {
						subjectsQuery(input);
						if (!subjectSearch.answered) {
							return { data: undefined };
						}
						return input.unit === "USER"
							? { data: { data: { subjects: [{ id: GRACE_USER_ID, name: "Grace Hopper", detail: "grace@example.com" }] } } }
							: { data: { data: { subjects: [{ id: LOCATION_ID, name: "KLCC", detail: null }] } } };
					},
				},
			},
		},
	}),
}));

const onSet = vi.fn<(override: OverrideInput) => Promise<void>>();
const onRemove = vi.fn<(overrideId: string, reason: string) => Promise<void>>();

function renderOverrides(canChange: boolean, overrides = [flagOverride()]): void {
	render(<OverridesCard flagTitle="Customer tiers" overrides={overrides} canChange={canChange} pending={false} onSet={onSet} onRemove={onRemove} />, {
		wrapper: UiKitTestProviders,
	});
}

async function press(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	subjectSearch.answered = true;
	onSet.mockResolvedValue(undefined);
	onRemove.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("OverridesCard", () => {
	installJsdomUiShims();

	it("lists who is forced to what, naming unnamed subjects by id and a branch by its merchant", () => {
		renderOverrides(false, [
			flagOverride(),
			flagOverride({
				id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1d02",
				unit: "LOCATION",
				subjectId: LOCATION_ID,
				subjectName: null,
				tenantName: "Acme Coffee",
				on: false,
				updatedByName: null,
			}),
		]);

		const table = screen.getByRole("table", { name: "Overrides" });
		expect(within(table).getByText("Grace Hopper")).toBeTruthy();
		expect(within(table).getByText(LOCATION_ID)).toBeTruthy();
		expect(within(table).getByText(/Branch · Acme Coffee/u)).toBeTruthy();
		expect(within(table).getByText("Off")).toBeTruthy();
		expect(screen.queryByRole("form", { name: "Add an override" })).toBeNull();
	});

	it("removes an override with a reason", async () => {
		renderOverrides(true);

		fireEvent.change(screen.getByLabelText("Why remove it"), { target: { value: "Support case closed" } });
		await press("Remove");

		await waitFor((): void => {
			expect(onRemove).toHaveBeenCalledWith(flagOverride().id, "Support case closed");
		});
	});

	it("forces a found person off, then clears the form", async () => {
		renderOverrides(true);

		fireEvent.change(screen.getByLabelText("Search by name"), { target: { value: " grace " } });
		expect(subjectsQuery).toHaveBeenLastCalledWith({ unit: "USER", search: "grace" });
		await chooseOption("Person", "Grace Hopper · grace@example.com");
		fireEvent.click(screen.getByRole("switch", { name: "Force it on" }));
		fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: "QA account for the release" } });
		await press("Add override");

		await waitFor((): void => {
			expect(onSet).toHaveBeenCalledWith({ unit: "USER", subjectId: GRACE_USER_ID, on: false, reason: "QA account for the release" });
		});
		await waitFor((): void => {
			expect(screen.getByLabelText("Why (kept in the audit log)")).toHaveProperty("value", "");
		});
	});

	it("starts over on the subject when the kind of subject changes, and asks for one before saving", async () => {
		renderOverrides(true);

		await chooseOption("For a", "Branch");
		expect(subjectsQuery).toHaveBeenLastCalledWith({ unit: "LOCATION" });
		expect(screen.getByLabelText("Branch").textContent).toContain("Pick one");
		await press("Add override");

		expect(onSet).not.toHaveBeenCalled();
		await chooseOption("Branch", "KLCC");
		expect(screen.getByLabelText("Branch").textContent).toContain("KLCC");
	});

	it("offers no one to pick while the search has not answered", async () => {
		subjectSearch.answered = false;
		renderOverrides(true);

		expect(screen.getByLabelText("Person").textContent).toContain("Pick one");
		await chooseOption("Person", "Pick one");
		expect(screen.getAllByRole("option")).toHaveLength(1);
		subjectSearch.answered = true;
	});

	it("says when nothing is forced", () => {
		renderOverrides(false, []);

		expect(screen.queryByRole("table", { name: "Overrides" })).toBeNull();
	});
});

describe("RevisionHistoryCard", () => {
	it("says when there is no history yet, loaded or not", () => {
		render(<RevisionHistoryCard revisions={undefined} />, { wrapper: UiKitTestProviders });
		expect(screen.getByText("No changes yet: the code default decides.")).toBeTruthy();
		cleanup();

		render(<RevisionHistoryCard revisions={[]} />, { wrapper: UiKitTestProviders });
		expect(screen.getByText("No changes yet: the code default decides.")).toBeTruthy();
	});

	it("lists each revision with where it came from, who wrote it and who decided it", () => {
		render(
			<RevisionHistoryCard
				revisions={[
					flagRevision(),
					flagRevision({
						id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1c09",
						number: 2,
						status: "SUPERSEDED",
						source: "PROMOTION",
						promotedFrom: "staging",
						authorName: null,
						decidedByName: null,
						decisionReason: null,
					}),
				]}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		const table = screen.getByRole("table", { name: "Revisions" });
		expect(within(table).getByText("Promoted from staging")).toBeTruthy();
		expect(within(table).getByText("Looks right")).toBeTruthy();
		expect(within(table).getAllByText("—")).toHaveLength(2);
	});
});
