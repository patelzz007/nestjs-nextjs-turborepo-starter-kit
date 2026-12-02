// @vitest-environment jsdom
// "Add …" in a dialog. Create posts the form with the draft's idempotency key; success reloads the board, names the
// new item and closes; a failure keeps the dialog open with the reason. Cancel and Escape both close it, and a closed
// dialog (no draft) draws no form.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CreateKanbanTaskInput } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { column, TODO_ID } from "../../lib/__tests__/kanban-fixtures";
import { emptyTaskFormValues } from "../../lib/kanban-task-form";
import { columnHeadingOf } from "../kanban-board-columns";
import { CreateKanbanTaskDialog } from "../create-kanban-task-dialog";

interface CreateCall {
	readonly input: CreateKanbanTaskInput;
	readonly idempotencyKey: string;
}

interface CreateOptions {
	readonly onSuccess: (response: { readonly data: { readonly type: "EPIC"; readonly title: string; readonly parentId: string | null } }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

const { createMutate, invalidate } = vi.hoisted(() => ({
	createMutate: vi.fn<(call: CreateCall) => void>(),
	invalidate: vi.fn<() => Promise<void>>(),
}));
const createOptions = vi.hoisted((): { current: CreateOptions | null } => ({ current: null }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({ ...(await importOriginal<object>()), useQueryClient: (): object => ({}) }));
vi.mock("@/contexts/kanban/lib/kanban-cache", () => ({ invalidateKanban: invalidate }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			kanban: {
				people: { useQuery: (): object => ({ data: undefined }) },
				items: { useQuery: (): object => ({ data: undefined, isFetching: false, isError: false }) },
				createTask: {
					useIdempotentMutation: (options: CreateOptions): object => {
						createOptions.current = options;
						return { mutate: createMutate, isPending: false };
					},
				},
			},
		},
	}),
}));

const COLUMNS = [columnHeadingOf(column(TODO_ID, "To do", []))];

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	createMutate.mockReset();
	invalidate.mockReset();
});

function renderDialog(open: boolean, onClose: () => void): void {
	render(<CreateKanbanTaskDialog draft={open ? emptyTaskFormValues({ columnId: TODO_ID, type: "EPIC" }) : null} board="PLANNING" columns={COLUMNS} onClose={onClose} />, {
		wrapper: UiKitTestProviders,
	});
}

function options(): CreateOptions {
	const current = createOptions.current;
	if (current === null) {
		throw new Error("the dialog asked for no mutation");
	}
	return current;
}

describe("CreateKanbanTaskDialog", () => {
	installJsdomUiShims();

	it("creates the item with the draft's key, then reloads, names it and closes", async () => {
		const onClose = vi.fn<() => void>();
		const success = vi.spyOn(toastMessage, "success");
		invalidate.mockResolvedValue(undefined);
		renderDialog(true, onClose);
		expect(screen.getByRole("heading", { name: "Add epic" })).toBeTruthy();

		fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Checkout" } });
		fireEvent.click(screen.getByRole("button", { name: "Create" }));
		await waitFor((): void => {
			expect(createMutate).toHaveBeenCalledTimes(1);
		});
		const [call] = createMutate.mock.calls.map(([first]) => first);
		expect(call?.input.title).toBe("Checkout");
		expect(call?.idempotencyKey).not.toBe("");

		await act(async (): Promise<void> => {
			await options().onSuccess({ data: { type: "EPIC", title: "Checkout", parentId: null } });
		});
		expect(invalidate).toHaveBeenCalledWith(expect.anything(), [null]);
		expect(success).toHaveBeenCalledWith({ title: "Epic created", description: "Checkout" });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("keeps the dialog open with the reason when creating fails", () => {
		const onClose = vi.fn<() => void>();
		const error = vi.spyOn(toastMessage, "error");
		renderDialog(true, onClose);
		act((): void => {
			options().onError(new Error("offline"));
		});
		expect(error).toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
	});

	it("closes on Cancel and on Escape", async () => {
		const onClose = vi.fn<() => void>();
		renderDialog(true, onClose);
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(onClose).toHaveBeenCalledTimes(1);

		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		await waitFor((): void => {
			expect(onClose).toHaveBeenCalledTimes(2);
		});
	});

	it("draws no form while closed", () => {
		renderDialog(false, vi.fn<() => void>());
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.queryByLabelText("Title")).toBeNull();
	});
});
