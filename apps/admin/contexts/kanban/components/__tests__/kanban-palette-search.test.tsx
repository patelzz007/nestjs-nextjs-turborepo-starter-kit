// @vitest-environment jsdom
// The palette's kanban search: it asks the API only for two characters or more and only with LIST on KANBAN_TASK,
// returns nothing until the answer arrives, and the items with no parent chain are drawn without one.
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { PERMISSION, type CapabilitySlug, type KanbanSearchResult } from "@workspace/shared";
import { Command, CommandList } from "@workspace/ui/components/command";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { KANBAN_PALETTE_RESULT_LIMIT, KanbanPaletteResults, useKanbanPaletteSearch } from "../kanban-palette-results";

const RESULT: KanbanSearchResult = {
	id: "0199d0c0-0000-7000-8000-0000000000c1",
	key: null,
	type: "EPIC",
	title: "Payments",
	priority: "HIGH",
	storyPoints: null,
	assignee: null,
	column: { id: "0199d0c0-0000-7000-8000-0000000000a1", board: "PLANNING", title: "Ideas", stage: "BACKLOG" },
	ancestors: [],
	match: "TITLE",
};

interface SearchState {
	answer: readonly KanbanSearchResult[] | undefined;
}

const search = vi.hoisted((): SearchState => ({ answer: undefined }));
const { searchQuery } = vi.hoisted(() => ({ searchQuery: vi.fn<(input: object, options: { readonly enabled: boolean }) => void>() }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			kanban: {
				search: {
					useQuery: (input: object, options: { readonly enabled: boolean }): object => {
						searchQuery(input, options);
						return { data: search.answer === undefined ? undefined : { data: { results: search.answer } } };
					},
				},
			},
		},
	}),
}));

class NoopResizeObserver {
	public observe(): void {
		return undefined;
	}
	public unobserve(): void {
		return undefined;
	}
	public disconnect(): void {
		return undefined;
	}
}

beforeAll((): void => {
	vi.stubGlobal("ResizeObserver", NoopResizeObserver);
	Element.prototype.scrollIntoView = (): void => undefined;
});

afterEach((): void => {
	cleanup();
	search.answer = undefined;
	vi.clearAllMocks();
});

function withAbility(capabilities: readonly CapabilitySlug[]): ({ children }: { readonly children: React.ReactNode }) => React.JSX.Element {
	return function AbilityWrapper({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
		return (
			<SessionAbilityProvider capabilities={capabilities} namespace="platform">
				{children}
			</SessionAbilityProvider>
		);
	};
}

describe("useKanbanPaletteSearch", () => {
	it("searches only for two characters or more, with LIST on kanban items, and has nothing until the answer arrives", () => {
		const { result, rerender } = renderHook((query: string) => useKanbanPaletteSearch(query), {
			initialProps: " s ",
			wrapper: withAbility([PERMISSION.KANBAN_TASK.LIST]),
		});
		expect(result.current).toEqual([]);
		expect(searchQuery).toHaveBeenLastCalledWith({ q: "s", limit: KANBAN_PALETTE_RESULT_LIMIT }, { enabled: false });

		rerender("pay");
		expect(result.current).toEqual([]);
		expect(searchQuery).toHaveBeenLastCalledWith({ q: "pay", limit: KANBAN_PALETTE_RESULT_LIMIT }, { enabled: true });

		search.answer = [RESULT];
		rerender("pay ");
		expect(result.current).toEqual([RESULT]);
	});

	it("never searches without LIST on kanban items", () => {
		search.answer = [RESULT];
		const { result } = renderHook(() => useKanbanPaletteSearch("payments"), { wrapper: withAbility([]) });

		expect(result.current).toEqual([]);
		expect(searchQuery).toHaveBeenLastCalledWith(expect.anything(), { enabled: false });
	});
});

describe("KanbanPaletteResults without a parent chain or a record on screen", () => {
	it("draws an item with no parents as its title alone, and no actions group without a record", () => {
		render(
			<Command shouldFilter={false}>
				<CommandList>
					<KanbanPaletteResults focus={null} actions={[]} items={[RESULT]} onRunAction={vi.fn()} onOpenItem={vi.fn()} />
				</CommandList>
			</Command>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByText("Payments")).toBeTruthy();
		expect(screen.queryByText(/Actions for/u)).toBeNull();
		expect(screen.queryByText("›", { exact: false })).toBeNull();
	});
});
