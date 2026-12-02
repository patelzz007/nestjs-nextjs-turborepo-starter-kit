// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { epochMs, type SavedListView } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import { accessibilityViolations } from "@workspace/ui/testing/axe";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { currentQuery, SavedViewsMenu } from "@/contexts/saved-views/components/saved-views-menu";

const { listQuery, createMutate, removeMutate, push, search } = vi.hoisted(() => ({
	listQuery: vi.fn(),
	createMutate: vi.fn(),
	removeMutate: vi.fn(),
	push: vi.fn(),
	search: { value: "filter%5Bstatus%5D=locked" },
}));

vi.mock("next/navigation", () => ({
	useRouter: (): object => ({ push }),
	usePathname: (): string => "/users",
	useSearchParams: (): URLSearchParams => new URLSearchParams(search.value),
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({ ...(await importOriginal<object>()), useQueryClient: (): object => ({ invalidateQueries: vi.fn() }) }));
interface ViewMutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

/** The create and remove handlers, as the menu last registered them. */
interface ViewMutationProbes {
	create: ViewMutationOptions | undefined;
	remove: ViewMutationOptions | undefined;
}

const viewMutations = vi.hoisted((): ViewMutationProbes => ({ create: undefined, remove: undefined }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			savedViews: {
				list: { useQuery: listQuery },
				create: {
					useMutation: (options: ViewMutationOptions): object => {
						viewMutations.create = options;
						return { mutate: createMutate, isPending: false };
					},
				},
				remove: {
					useMutation: (options: ViewMutationOptions): object => {
						viewMutations.remove = options;
						return { mutate: removeMutate, isPending: false };
					},
				},
			},
		},
	}),
}));

const AT = epochMs(Date.UTC(2026, 10, 3, 9, 0));
const MINE: SavedListView = {
	id: "0190f0e0-0000-7000-8000-000000000001",
	listKey: "admin.users",
	name: "Locked out",
	query: "?filter[status]=locked",
	shared: false,
	mine: true,
	ownerName: null,
	createdAt: AT,
};
const THEIRS: SavedListView = {
	id: "0190f0e0-0000-7000-8000-000000000002",
	listKey: "admin.users",
	name: "Active accounts",
	query: "?filter[status]=active",
	shared: true,
	mine: false,
	ownerName: "Sam Staff",
	createdAt: AT,
};

beforeEach((): void => {
	listQuery.mockReturnValue({ data: { data: { views: [MINE, THEIRS] } } });
	search.value = "filter%5Bstatus%5D=locked";
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

function openMenu(): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: "Saved views" }));
	});
}

describe("currentQuery", () => {
	it("is the list's query as a view keeps it", () => {
		expect(currentQuery("a=1")).toBe("?a=1");
		expect(currentQuery("")).toBe("");
	});
});

describe("SavedViewsMenu", () => {
	it("lists your views and the ones others shared, and opens one by going to its URL", () => {
		render(<SavedViewsMenu listKey="admin.users" />, { wrapper: UiKitTestProviders });
		openMenu();
		expect(listQuery).toHaveBeenCalledWith({ listKey: "admin.users" });
		const list = within(screen.getByRole("list", { name: "Saved views" }));
		expect(list.getByText("Shared by Sam Staff")).toBeTruthy();
		act((): void => {
			fireEvent.click(list.getByRole("button", { name: /Active accounts/u }));
		});
		expect(push).toHaveBeenCalledWith("/users?filter[status]=active");
	});

	it("saves the filters you have now under a name, shared when asked", () => {
		render(<SavedViewsMenu listKey="admin.users" />, { wrapper: UiKitTestProviders });
		openMenu();
		const save = screen.getByRole("button", { name: "Save view" });
		expect(save).toHaveProperty("disabled", true);
		act((): void => {
			fireEvent.change(screen.getByLabelText("Save the current view as"), { target: { value: "Locked this week" } });
			fireEvent.click(screen.getByRole("switch", { name: "Share with the other staff" }));
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Save view" }));
		});
		expect(createMutate).toHaveBeenCalledWith({ listKey: "admin.users", name: "Locked this week", query: "?filter%5Bstatus%5D=locked", shared: true });
	});

	it("saves nothing when the form is sent without a name (Enter in the empty box)", () => {
		render(<SavedViewsMenu listKey="admin.users" />, { wrapper: UiKitTestProviders });
		openMenu();

		const box = screen.getByLabelText("Save the current view as");
		const form = box.closest("form");
		if (form === null) {
			throw new Error("the name box sits in the save form");
		}
		act((): void => {
			fireEvent.submit(form);
		});

		expect(createMutate).not.toHaveBeenCalled();
	});

	it("lets you remove only your own views", () => {
		render(<SavedViewsMenu listKey="admin.users" />, { wrapper: UiKitTestProviders });
		openMenu();
		expect(screen.queryByRole("button", { name: "Remove Active accounts" })).toBeNull();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Remove Locked out" }));
		});
		expect(removeMutate).toHaveBeenCalledWith({ viewId: MINE.id });
	});

	it("says how to start when there are no views", () => {
		listQuery.mockReturnValue({ data: { data: { views: [] } } });
		render(<SavedViewsMenu listKey="admin.users" />, { wrapper: UiKitTestProviders });
		openMenu();
		expect(screen.getByText(/No saved views yet/u)).toBeTruthy();
	});

	it("has no serious accessibility problems (enhancement 3.2)", async () => {
		render(<SavedViewsMenu listKey="admin.users" />, { wrapper: UiKitTestProviders });
		openMenu();
		await expect(accessibilityViolations(document.body)).resolves.toStrictEqual([]);
	});

	it("marks your shared views and names a shared view's owner even when it has none, and waits for the views to load", () => {
		listQuery.mockReturnValue({
			data: {
				data: {
					views: [
						{ ...MINE, shared: true },
						{ ...THEIRS, ownerName: null },
					],
				},
			},
		});
		const { rerender } = render(<SavedViewsMenu listKey="admin.users" />, { wrapper: UiKitTestProviders });
		openMenu();
		expect(screen.getByText("Shared with the staff")).toBeTruthy();
		expect(screen.getByText("Shared by a staff member")).toBeTruthy();

		listQuery.mockReturnValue({ data: undefined });
		rerender(<SavedViewsMenu listKey="admin.users" />);
		expect(screen.getByText(/No saved views yet/u)).toBeTruthy();
	});

	it("says a save or a removal worked, or why it did not", async () => {
		const success = vi.spyOn(toastMessage, "success");
		const failure = vi.spyOn(toastMessage, "error");
		render(<SavedViewsMenu listKey="admin.users" />, { wrapper: UiKitTestProviders });

		await act(async (): Promise<void> => {
			await viewMutations.create?.onSuccess();
			await viewMutations.remove?.onSuccess();
		});
		act((): void => {
			viewMutations.create?.onError(new Error("down"));
			viewMutations.remove?.onError(new Error("down"));
		});

		expect(success.mock.calls.map(([toast]) => toast.title)).toEqual(["View saved", "View removed"]);
		expect(failure.mock.calls.map(([toast]) => toast.title)).toEqual(["Could not save the view", "Could not remove the view"]);
	});
});
