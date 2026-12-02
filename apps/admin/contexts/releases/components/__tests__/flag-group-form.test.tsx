// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FlagGroupSchema, type FlagGroup } from "@workspace/shared";
import { chooseOption } from "@workspace/ui/testing/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlagGroupFormPage } from "@/contexts/releases/components/flag-group-form";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

type Outcome = { readonly ok: true } | { readonly ok: false; readonly error: Error };

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: FlagGroup }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface FormState {
	group: FlagGroup | undefined;
	outcome: Outcome;
	readonly saved: object[];
}

const state = vi.hoisted((): FormState => ({ group: undefined, outcome: { ok: true }, saved: [] }));
const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

function mutation(options: MutationOptions): object {
	return {
		isPending: false,
		mutateAsync: async (input: object): Promise<void> => {
			state.saved.push(input);
			if (state.outcome.ok) {
				await options.onSuccess({ data: CONDITION_GROUP });
				return;
			}
			options.onError(state.outcome.error);
		},
	};
}

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			featureFlags: {
				group: { useQuery: (): object => ({ data: state.group === undefined ? undefined : { data: state.group } }) },
				createGroup: { useMutation: mutation },
				updateGroup: { useMutation: mutation },
			},
		},
	}),
}));

const CONDITION_GROUP: FlagGroup = FlagGroupSchema.parse({
	id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1d30",
	key: "staff",
	name: "Staff",
	description: "Everyone on the platform team",
	definition: { kind: "CONDITIONS", conditions: [{ attribute: "PLATFORM_STAFF", is: true }] },
	memberCount: 0,
	usedBy: [],
	updatedAt: 1_790_812_800_000,
	updatedByName: "Ada",
});

const LIST_GROUP: FlagGroup = FlagGroupSchema.parse({
	...CONDITION_GROUP,
	id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1d31",
	key: "beta-testers",
	name: "Beta testers",
	definition: { kind: "LIST", unit: "TENANT" },
	memberCount: 12,
});

function renderPage(groupId: string | null): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<FlagGroupFormPage groupId={groupId} />
		</QueryClientProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

function type(label: string, value: string): void {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function save(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	state.group = undefined;
	state.outcome = { ok: true };
	state.saved.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("FlagGroupFormPage", () => {
	installJsdomUiShims();

	it("creates a condition group from the conditions added, then opens it", async () => {
		renderPage(null);

		expect(screen.getByRole("heading", { name: "New flag group" })).toBeTruthy();
		type("Key", " staff ");
		type("Name", "Staff");
		type("Description", "Everyone on the platform team");
		fireEvent.click(screen.getByRole("button", { name: "Add condition" }));
		type("Why (kept in the audit log)", "Staff try every change first");
		await save("Create group");

		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.releases.groups.detail(CONDITION_GROUP.id));
		});
		expect(state.saved).toEqual([
			expect.objectContaining({ key: "staff", name: "Staff", definition: { kind: "CONDITIONS", conditions: [expect.objectContaining({ attribute: "PLATFORM_STAFF" })] } }),
		]);
	});

	it("adds a condition on another attribute, and removes one", async () => {
		renderPage(null);

		await chooseOption("Add a condition on", "Email domain");
		fireEvent.click(screen.getByRole("button", { name: "Add condition" }));
		expect(screen.getByRole("button", { name: "Remove the Email domain condition" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Remove the Email domain condition" }));
		expect(screen.queryByRole("button", { name: "Remove the Email domain condition" })).toBeNull();
	});

	it("creates a listed group of the unit chosen, with no conditions to fill", async () => {
		renderPage(null);

		type("Key", "beta-testers");
		type("Name", "Beta testers");
		await chooseOption("Kind", "A list of subjects");
		expect(screen.queryByRole("button", { name: "Add condition" })).toBeNull();
		await chooseOption("It lists", "Merchant");
		type("Why (kept in the audit log)", "Shops trying the new claim flow");
		await save("Create group");

		await waitFor((): void => {
			expect(state.saved).toEqual([expect.objectContaining({ key: "beta-testers", definition: { kind: "LIST", unit: "TENANT" } })]);
		});
	});

	it("says what is wrong with an incomplete group, and saves nothing", async () => {
		renderPage(null);

		await save("Create group");

		expect(screen.getByText(/✖/u)).toBeTruthy();
		expect(state.saved).toEqual([]);
	});

	it("holds a placeholder while the group loads", () => {
		renderPage(CONDITION_GROUP.id);

		expect(screen.queryByRole("heading")).toBeNull();
	});

	it("edits a condition group's name and conditions, never its key or kind", async () => {
		state.group = CONDITION_GROUP;
		renderPage(CONDITION_GROUP.id);

		expect(screen.getByRole("heading", { name: "Edit: Staff" })).toBeTruthy();
		expect(screen.queryByLabelText("Key")).toBeNull();
		expect(screen.queryByLabelText("Kind")).toBeNull();
		type("Name", "Platform staff");
		type("Why (kept in the audit log)", "Clearer name");
		await save("Save group");

		await waitFor((): void => {
			expect(state.saved).toEqual([
				expect.objectContaining({ groupId: CONDITION_GROUP.id, name: "Platform staff", conditions: [{ attribute: "PLATFORM_STAFF", is: true }], reason: "Clearer name" }),
			]);
		});
	});

	it("edits a listed group without conditions, and reports a refused save", async () => {
		state.group = LIST_GROUP;
		state.outcome = { ok: false, error: new Error("The group changed meanwhile") };
		renderPage(LIST_GROUP.id);

		expect(screen.queryByRole("button", { name: "Add condition" })).toBeNull();
		type("Why (kept in the audit log)", "Agreed at the release review");
		await save("Save group");

		await waitFor((): void => {
			expect(state.saved).toEqual([expect.objectContaining({ groupId: LIST_GROUP.id, conditions: null })]);
		});
		expect(push).not.toHaveBeenCalled();
	});

	it("saves a condition changed in place", async () => {
		state.group = CONDITION_GROUP;
		renderPage(CONDITION_GROUP.id);

		fireEvent.click(screen.getByRole("switch", { name: "Is platform staff" }));
		type("Why (kept in the audit log)", "Everyone but the staff");
		await save("Save group");

		await waitFor((): void => {
			expect(state.saved).toEqual([expect.objectContaining({ conditions: [{ attribute: "PLATFORM_STAFF", is: false }] })]);
		});
	});

	it("changes one condition in place, keeping the others", async () => {
		state.group = CONDITION_GROUP;
		renderPage(CONDITION_GROUP.id);
		fireEvent.click(screen.getByRole("button", { name: "Add condition" }));

		const [firstSwitch] = screen.getAllByRole("switch", { name: "Is platform staff" });
		if (firstSwitch === undefined) {
			throw new Error("the group has no staff condition");
		}
		fireEvent.click(firstSwitch);
		type("Why (kept in the audit log)", "Only the first condition flips");
		await save("Save group");

		await waitFor((): void => {
			expect(state.saved).toEqual([
				expect.objectContaining({
					conditions: [
						{ attribute: "PLATFORM_STAFF", is: false },
						{ attribute: "PLATFORM_STAFF", is: true },
					],
				}),
			]);
		});
	});

	it("keeps a new group's form when the API refuses it", async () => {
		state.outcome = { ok: false, error: new Error("That key is taken") };
		renderPage(null);

		type("Key", "staff");
		type("Name", "Staff");
		fireEvent.click(screen.getByRole("button", { name: "Add condition" }));
		type("Why (kept in the audit log)", "Staff try every change first");
		await save("Create group");

		await waitFor((): void => {
			expect(state.saved).toHaveLength(1);
		});
		expect(push).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Key")).toHaveProperty("value", "staff");
	});

	it("says what is wrong with an edit, and saves nothing", async () => {
		state.group = CONDITION_GROUP;
		renderPage(CONDITION_GROUP.id);

		type("Name", "");
		await save("Save group");

		expect(screen.getByText(/✖/u)).toBeTruthy();
		expect(state.saved).toEqual([]);
	});
});
