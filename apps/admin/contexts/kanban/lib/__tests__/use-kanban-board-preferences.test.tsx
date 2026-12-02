// @vitest-environment jsdom
// The toolbar's remembered choices: what is saved, what a reset forgets per board, and a refused write.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { useKanbanBoardPreferences } from "../kanban-board-preferences";

interface MutationOptions {
	readonly onSuccess: () => void;
	readonly onError: (error: Error) => void;
}

const mocks = vi.hoisted(
	(): {
		readonly preferences: { current: { readonly data: { readonly preferences: readonly object[] } } | undefined };
		readonly setPreference: Mock<(input: object) => void>;
		readonly resetPreference: Mock<(input: object) => void>;
		readonly options: MutationOptions[];
		readonly toastMutationError: Mock<(title: string, error: Error) => void>;
	} => ({
		preferences: { current: undefined },
		setPreference: vi.fn<(input: object) => void>(),
		resetPreference: vi.fn<(input: object) => void>(),
		options: [],
		toastMutationError: vi.fn<(title: string, error: Error) => void>(),
	}),
);

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			auth: {
				preferences: { useQuery: (): object => ({ data: mocks.preferences.current }) },
				setPreference: {
					useMutation: (options: MutationOptions): object => {
						mocks.options.push(options);
						return { mutate: mocks.setPreference };
					},
				},
				resetPreference: { useMutation: (): object => ({ mutate: mocks.resetPreference }) },
			},
		},
	}),
}));
vi.mock("@/lib/api/mutation-error", () => ({ toastMutationError: mocks.toastMutationError }));

function wrapper({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

afterEach((): void => {
	vi.clearAllMocks();
	mocks.options.length = 0;
	mocks.preferences.current = undefined;
});

describe("useKanbanBoardPreferences", () => {
	it("has no preferences until they load", () => {
		const { result } = renderHook(() => useKanbanBoardPreferences(), { wrapper });

		expect(result.current.preferences).toEqual([]);
	});

	it("lists the saved preferences once loaded", () => {
		const saved = [{ key: "board.execution.groupBy", value: "story", version: 1 }];
		mocks.preferences.current = { data: { preferences: saved } };
		const { result } = renderHook(() => useKanbanBoardPreferences(), { wrapper });

		expect(result.current.preferences).toEqual(saved);
	});

	it("saves a board's grouping and the subtask toggle under their own keys", () => {
		const { result } = renderHook(() => useKanbanBoardPreferences(), { wrapper });

		result.current.saveGroupBy("PLANNING", "epic");
		result.current.saveShowSubtasks(true);

		expect(mocks.setPreference.mock.calls).toEqual([[{ key: "board.planning.groupBy", value: "epic" }], [{ key: "board.execution.showSubtasks", value: true }]]);
	});

	it("forgets the subtask toggle only on the execution board", () => {
		const { result } = renderHook(() => useKanbanBoardPreferences(), { wrapper });

		result.current.reset("PLANNING");
		expect(mocks.resetPreference.mock.calls).toEqual([[{ key: "board.planning.groupBy" }]]);

		result.current.reset("EXECUTION");
		expect(mocks.resetPreference.mock.calls.slice(1)).toEqual([[{ key: "board.execution.groupBy" }], [{ key: "board.execution.showSubtasks" }]]);
	});

	it("says when a choice could not be remembered", () => {
		renderHook(() => useKanbanBoardPreferences(), { wrapper });
		const refused = new Error("Forbidden");

		mocks.options.at(-1)?.onError(refused);

		expect(mocks.toastMutationError).toHaveBeenCalledWith("Could not remember that choice", refused);
	});
});
