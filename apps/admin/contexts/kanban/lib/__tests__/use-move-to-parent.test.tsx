// @vitest-environment jsdom
// Move to…: under a new parent or under none, with an Undo that puts the item back (and says so only when it did).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { KanbanItemRef } from "@workspace/shared";
import * as React from "react";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { kanbanTaskDetail } from "@/testing/kanban-test-fixtures";

import { itemLabel, useMoveToParent, type KanbanMoveSubject } from "../use-move-to-parent";

interface MoveInput {
	readonly taskId: string;
	readonly parentId: string | null;
	readonly version: number;
}

interface SuccessToast {
	readonly title: string;
	readonly actionProps: { readonly onClick: () => void };
}

const mocks = vi.hoisted(
	(): {
		readonly mutateAsync: Mock<(input: MoveInput) => Promise<{ readonly data: object }>>;
		readonly success: Mock<(toast: SuccessToast) => void>;
		readonly info: Mock<(toast: { readonly title: string }) => void>;
	} => ({
		mutateAsync: vi.fn<(input: MoveInput) => Promise<{ readonly data: object }>>(),
		success: vi.fn<(toast: SuccessToast) => void>(),
		info: vi.fn<(toast: { readonly title: string }) => void>(),
	}),
);

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { kanban: { moveToParent: { useMutation: (): object => ({ mutateAsync: mocks.mutateAsync, isPending: false }) } } } }),
}));
vi.mock("@workspace/ui/components/toast", () => ({ toastMessage: { success: mocks.success, info: mocks.info } }));
vi.mock("../kanban-cache", () => ({ invalidateKanban: (): Promise<void> => Promise.resolve() }));

const EPIC: KanbanItemRef = { id: "0199d0c0-0000-7000-8000-0000000005e1", key: "EPIC-1", type: "EPIC", title: "Loyalty" };
const SUBJECT: KanbanMoveSubject = { id: "0199d0c0-0000-7000-8000-0000000005f1", version: 3, parentId: EPIC.id, parent: EPIC };

function wrapper({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

afterEach((): void => {
	vi.clearAllMocks();
});

describe("itemLabel", () => {
	it("names an item by its key, its title without one, and no item as no parent", () => {
		expect(itemLabel(EPIC)).toBe("EPIC-1");
		expect(itemLabel({ ...EPIC, key: null })).toBe("Loyalty");
		expect(itemLabel(null)).toBe("no parent");
	});
});

describe("useMoveToParent", () => {
	it("moves an item out from under its parent, and Undo puts it back", async () => {
		const moved = kanbanTaskDetail({ id: SUBJECT.id, version: 4, parentId: null });
		mocks.mutateAsync.mockResolvedValue({ data: moved });
		const { result } = renderHook(() => useMoveToParent(), { wrapper });

		await expect(result.current.move(SUBJECT, null)).resolves.toBe(moved);
		expect(mocks.mutateAsync).toHaveBeenCalledWith({ taskId: SUBJECT.id, parentId: null, version: 3 });
		const toast = mocks.success.mock.calls.at(0)?.at(0);
		expect(toast?.title).toBe("Moved to no parent");

		toast?.actionProps.onClick();
		await waitFor((): void => {
			expect(mocks.info).toHaveBeenCalledWith({ title: "Moved back to EPIC-1" });
		});
		expect(mocks.mutateAsync).toHaveBeenLastCalledWith({ taskId: SUBJECT.id, parentId: EPIC.id, version: 4 });
	});

	it("says nothing more when the Undo itself is refused", async () => {
		mocks.mutateAsync.mockResolvedValueOnce({ data: kanbanTaskDetail({ id: SUBJECT.id, version: 4, parentId: null }) }).mockRejectedValueOnce(new Error("stale"));
		const { result } = renderHook(() => useMoveToParent(), { wrapper });
		await result.current.move(SUBJECT, null);

		mocks.success.mock.calls.at(0)?.at(0)?.actionProps.onClick();

		await waitFor((): void => {
			expect(mocks.mutateAsync).toHaveBeenCalledTimes(2);
		});
		expect(mocks.info).not.toHaveBeenCalled();
	});

	it("keeps the item where it was when the move is refused", async () => {
		mocks.mutateAsync.mockRejectedValue(new Error("stale"));
		const { result } = renderHook(() => useMoveToParent(), { wrapper });

		await expect(result.current.move(SUBJECT, EPIC)).resolves.toBeNull();
		expect(mocks.success).not.toHaveBeenCalled();
	});
});
