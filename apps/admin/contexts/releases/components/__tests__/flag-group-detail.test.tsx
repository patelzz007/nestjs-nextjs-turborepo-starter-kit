// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { PERMISSION, type CapabilitySlug, type FlagGroup } from "@workspace/shared";
import { chooseOption } from "@workspace/ui/testing/select";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlagGroupDetailView } from "@/contexts/releases/components/flag-group-detail";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { ADA_USER_ID, flagGroup, GRACE_USER_ID, RELEASE_FIXTURE_NOW } from "@/testing/release-fixtures";

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: { readonly changed: number; readonly memberCount: number } }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface DetailState {
	group: FlagGroup | undefined;
	members: { readonly data: readonly object[]; readonly totalPages: number } | undefined;
	failing: ReadonlySet<string>;
	readonly calls: Map<string, object[]>;
	readonly pagesAsked: number[];
}

const state = vi.hoisted((): DetailState => ({ group: undefined, members: undefined, failing: new Set<string>(), calls: new Map<string, object[]>(), pagesAsked: [] }));
const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: false,
		mutateAsync: async (input: object): Promise<void> => {
			state.calls.set(name, [...(state.calls.get(name) ?? []), input]);
			if (state.failing.has(name)) {
				const error = new ApiError({ message: `${name} was refused`, error: "CONFLICT", statusCode: 409 });
				options.onError(error);
				throw error;
			}
			await options.onSuccess({ data: { changed: 2, memberCount: 14 } });
		},
	});
}

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			featureFlags: {
				group: { useQuery: (): object => ({ data: state.group === undefined ? undefined : { data: state.group } }) },
				groupMembers: {
					useQuery: (input: { readonly page: number }): object => {
						state.pagesAsked.push(input.page);
						return {
							data:
								state.members === undefined
									? undefined
									: {
											data: state.members.data,
											meta: {
												correlationId: "c",
												timestamp: 0,
												limit: 25,
												total: 30,
												page: input.page,
												totalPages: state.members.totalPages,
												nextCursor: null,
												hasNext: false,
												hasPrevious: false,
											},
										},
						};
					},
				},
				removeGroup: { useMutation: mutation("remove") },
				changeGroupMembers: { useMutation: mutation("members") },
			},
		},
	}),
}));

const LISTED: FlagGroup = flagGroup({ name: "Beta testers", definition: { kind: "LIST", unit: "USER" }, memberCount: 12, usedBy: [], updatedByName: null });

const CHANGE_GROUPS: readonly CapabilitySlug[] = [PERMISSION.FEATURE_FLAG_GROUP.READ, PERMISSION.FEATURE_FLAG_GROUP.UPDATE];

function renderDetail(capabilities: readonly CapabilitySlug[] = CHANGE_GROUPS): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={capabilities} namespace="platform">
				<FlagGroupDetailView groupId={flagGroup().id} />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

async function press(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	state.group = flagGroup();
	state.members = {
		data: [
			{ subjectId: ADA_USER_ID, name: "Ada Lovelace", addedAt: RELEASE_FIXTURE_NOW, addedByName: "Grace" },
			{ subjectId: GRACE_USER_ID, name: null, addedAt: RELEASE_FIXTURE_NOW, addedByName: null },
		],
		totalPages: 2,
	};
	state.failing = new Set<string>();
	state.calls.clear();
	state.pagesAsked.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("FlagGroupDetailView", () => {
	installJsdomUiShims();

	it("holds a placeholder until the group arrives", () => {
		state.group = undefined;
		renderDetail();

		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
	});

	it("lists a condition group's conditions and the rules that name it, and keeps it from removal", () => {
		renderDetail();

		expect(screen.getByRole("heading", { level: 1, name: "Staff" })).toBeTruthy();
		expect(screen.getByText(/by Ada$/u)).toBeTruthy();
		expect(screen.getByText("Named by the rules of customer-tiers.")).toBeTruthy();
		expect(screen.getByText("Edit").closest("a")?.getAttribute("href")).toBe(ROUTES.releases.groups.edit(flagGroup().id));
		expect(screen.queryByRole("button", { name: "Remove group" })).toBeNull();
	});

	it("removes an unused group, then returns to the list", async () => {
		state.group = LISTED;
		renderDetail();

		expect(screen.getByText("No rule names this group.")).toBeTruthy();
		fireEvent.change(screen.getByLabelText("Why remove it"), { target: { value: "The beta has ended" } });
		await press("Remove group");

		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.releases.groups.list);
		});
		expect(state.calls.get("remove")).toEqual([{ groupId: LISTED.id, reason: "The beta has ended" }]);
	});

	it("keeps the group when removing it is refused", async () => {
		state.failing = new Set(["remove"]);
		state.group = LISTED;
		renderDetail();

		fireEvent.change(screen.getByLabelText("Why remove it"), { target: { value: "The beta has ended" } });
		await press("Remove group");

		await waitFor((): void => {
			expect(state.calls.get("remove")).toHaveLength(1);
		});
		expect(push).not.toHaveBeenCalled();
	});

	it("pages through a listed group's members", () => {
		state.group = LISTED;
		renderDetail();

		expect(screen.getByText("Listed persons")).toBeTruthy();
		const table = screen.getByRole("table", { name: "Members" });
		expect(within(table).getByText("Ada Lovelace")).toBeTruthy();
		expect(within(table).getByText("—")).toBeTruthy();
		expect(screen.getByText("Page 1 of 2")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Next" }));
		expect(screen.getByText("Page 2 of 2")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Previous" }));
		expect(state.pagesAsked).toContain(2);
		expect(screen.getByText("Page 1 of 2")).toBeTruthy();
	});

	it("says when nobody is listed, and while the members load", () => {
		state.group = LISTED;
		state.members = { data: [], totalPages: 1 };
		renderDetail();
		expect(screen.getByText("Nobody listed yet.")).toBeTruthy();
		cleanup();

		state.members = undefined;
		renderDetail();
		expect(screen.queryByRole("table", { name: "Members" })).toBeNull();
		expect(screen.getByText("Page 1 of 1")).toBeTruthy();
	});

	it("adds and removes members by id, clearing the form after each", async () => {
		state.group = LISTED;
		renderDetail();

		fireEvent.change(screen.getByLabelText("Ids (up to 1,000, separated by commas or new lines)"), { target: { value: `${ADA_USER_ID},\n${GRACE_USER_ID}` } });
		fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: "New beta sign-ups" } });
		await press("Apply");
		await waitFor((): void => {
			expect(state.calls.get("members")).toEqual([{ groupId: LISTED.id, action: "ADD", subjectIds: [ADA_USER_ID, GRACE_USER_ID], reason: "New beta sign-ups" }]);
		});
		await waitFor((): void => {
			expect(screen.getByLabelText("Why (kept in the audit log)")).toHaveProperty("value", "");
		});

		await chooseOption("What to do", "Remove them");
		fireEvent.change(screen.getByLabelText("Ids (up to 1,000, separated by commas or new lines)"), { target: { value: ADA_USER_ID } });
		fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: "Left the beta" } });
		await press("Apply");
		await waitFor((): void => {
			expect(state.calls.get("members")).toHaveLength(2);
		});
	});

	it("keeps the members form when the change is refused", async () => {
		state.failing = new Set(["members"]);
		state.group = LISTED;
		renderDetail();

		fireEvent.change(screen.getByLabelText("Ids (up to 1,000, separated by commas or new lines)"), { target: { value: ADA_USER_ID } });
		fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: "New beta sign-ups" } });
		await press("Apply");

		await waitFor((): void => {
			expect(state.calls.get("members")).toHaveLength(1);
		});
		expect(screen.getByLabelText("Why (kept in the audit log)")).toHaveProperty("value", "New beta sign-ups");
	});

	it("shows a reader the members without the edit, members or removal forms", () => {
		state.group = LISTED;
		renderDetail([PERMISSION.FEATURE_FLAG_GROUP.READ]);

		expect(screen.getByRole("table", { name: "Members" })).toBeTruthy();
		expect(screen.queryByText("Edit")).toBeNull();
		expect(screen.queryByRole("form", { name: "Change the members" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Remove group" })).toBeNull();
	});
});
