// @vitest-environment jsdom
// The admin command palette's own behaviour, through the props it hands the shared palette: each quick action closes
// the palette and goes where it says (the theme toggle switches in place), a searchable page opens, a kanban item found
// by the search opens its page, the actions of the record on screen are offered for a plain or a `>` command search
// and hidden for a page (`/`) search, and menu icons are drawn by name. The shared palette is a probe here.
import { act, cleanup, render } from "@testing-library/react";
import type { AppCommandPaletteProps } from "@workspace/ui/components/app-command-palette";
import { CommandPaletteStoreProvider } from "@workspace/client/lib/features/command-palette/facade";
import { List as ListIcon } from "lucide-react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthorizedNavigationProvider } from "@/components/layout/authorized-navigation";
import { CommandPalette } from "@/components/layout/command-palette";
import type { KanbanPaletteResultsProps } from "@/contexts/kanban/components/kanban-palette-results";
import { ICON_MAP } from "@/lib/navigation/menu-icons";
import { usePublishFocusActions, type FocusAction, type FocusActions } from "@/lib/palette/focus-actions";
import { ADMIN_COMMAND_PALETTE_DEVTOOLS_NAME, ADMIN_COMMAND_PALETTE_STORAGE_KEY } from "@/lib/palette/store-config";
import { ROUTES } from "@/lib/routes";

const ITEM_ID = "0199d0c0-0000-7000-8000-0000000000c1";

/** The props the view last handed each probed child. */
interface Probes {
	palette: AppCommandPaletteProps | undefined;
	results: KanbanPaletteResultsProps | undefined;
}

const probes = vi.hoisted((): Probes => ({ palette: undefined, results: undefined }));
const { push, toggleTheme } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>(), toggleTheme: vi.fn<() => void>() }));

vi.mock("@workspace/ui/components/app-command-palette", () => ({
	AppCommandPalette: (props: AppCommandPaletteProps): React.JSX.Element => {
		probes.palette = props;
		return <>{props.extraResults}</>;
	},
}));

vi.mock("@/contexts/kanban/components/kanban-palette-results", () => ({
	useKanbanPaletteSearch: (query: string): readonly object[] => (query === "" ? [] : [{ id: ITEM_ID }]),
	KanbanPaletteResults: (props: KanbanPaletteResultsProps): null => {
		probes.results = props;
		return null;
	},
}));

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({
	useProgressRouter: (): object => ({ push }),
}));

vi.mock("@workspace/ui/hooks/use-theme-toggle", () => ({
	useThemeToggle: (): object => ({ toggleTheme }),
}));

function allowAll(): boolean {
	return true;
}

function Store({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return (
		<CommandPaletteStoreProvider storageKey={ADMIN_COMMAND_PALETTE_STORAGE_KEY} ownerId="admin-test-user" devtoolsName={ADMIN_COMMAND_PALETTE_DEVTOOLS_NAME}>
			<AuthorizedNavigationProvider searchableItems={[]} canAccessRoute={allowAll}>
				{children}
			</AuthorizedNavigationProvider>
		</CommandPaletteStoreProvider>
	);
}

const ran = vi.fn<() => void>();
const FOCUS: FocusActions = { heading: "STORY-1", actions: [{ id: "move", label: "Move to…", icon: ListIcon, run: ran }] };

/** A page showing one record, which publishes its actions for the palette. */
function RecordPage(): null {
	usePublishFocusActions(FOCUS);
	return null;
}

function paletteProps(): AppCommandPaletteProps {
	if (probes.palette === undefined) {
		throw new Error("the palette was not drawn");
	}
	return probes.palette;
}

function resultsProps(): KanbanPaletteResultsProps {
	if (probes.results === undefined) {
		throw new Error("the item results were not drawn");
	}
	return probes.results;
}

function firstRecordAction(): FocusAction {
	const [action] = resultsProps().actions;
	if (action === undefined) {
		throw new Error("no record action is offered");
	}
	return action;
}

function search(text: string): void {
	act((): void => {
		paletteProps().onSearchTextChange?.(text);
	});
}

beforeEach((): void => {
	localStorage.clear();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	probes.palette = undefined;
	probes.results = undefined;
});

describe("CommandPalette quick actions", () => {
	it("closes the palette and goes where each action says; the theme toggle switches in place", () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<CommandPalette open setOpen={setOpen} />, { wrapper: Store });

		for (const action of paletteProps().quickActions) {
			act((): void => {
				action.run();
			});
		}

		expect(toggleTheme).toHaveBeenCalledTimes(1);
		expect(push.mock.calls.map(([href]) => href)).toEqual([ROUTES.settings.index, ROUTES.account.index, ROUTES.home]);
		expect(setOpen).toHaveBeenCalledTimes(paletteProps().quickActions.length);
	});

	it("opens a searched page, and opens without a parent's open state when uncontrolled", () => {
		render(<CommandPalette />, { wrapper: Store });

		act((): void => {
			paletteProps().onNavigate("/users");
		});

		expect(push).toHaveBeenCalledWith("/users");
		expect(paletteProps().open).toBeUndefined();
	});

	it("draws a menu icon by name, and nothing for no name or a name it does not know", () => {
		render(<CommandPalette open setOpen={vi.fn()} />, { wrapper: Store });
		const [iconName] = Object.keys(ICON_MAP);

		const { container } = render(<>{paletteProps().renderIcon(iconName, "size-3")}</>);
		expect(container.querySelector("svg")).not.toBeNull();
		expect(paletteProps().renderIcon(undefined, "size-3")).toBeNull();
		expect(paletteProps().renderIcon("NoSuchIcon", "size-3")).toBeNull();
	});
});

describe("CommandPalette items and record actions", () => {
	it("opens a kanban item the search found, closing the palette", () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<CommandPalette open setOpen={setOpen} />, { wrapper: Store });

		search("ship");
		expect(paletteProps().hasExtraResults).toBe(true);
		act((): void => {
			resultsProps().onOpenItem(ITEM_ID);
		});

		expect(push).toHaveBeenCalledWith(ROUTES.kanban.task(ITEM_ID));
		expect(setOpen).toHaveBeenCalledWith(false);
	});

	it("offers the record's actions for a plain or a command search, and runs one; a page search hides them", () => {
		render(
			<>
				<RecordPage />
				<CommandPalette open setOpen={vi.fn()} />
			</>,
			{ wrapper: Store },
		);

		expect(resultsProps().actions.map((action) => action.label)).toEqual(["Move to…"]);
		search("> move");
		expect(resultsProps().actions.map((action) => action.label)).toEqual(["Move to…"]);
		act((): void => {
			resultsProps().onRunAction(firstRecordAction());
		});
		expect(ran).toHaveBeenCalledTimes(1);

		search("/ move");
		expect(resultsProps().actions).toEqual([]);
		expect(paletteProps().hasExtraResults).toBe(false);
	});
});

describe("CommandPalette without a record on screen", () => {
	it("offers no record actions", () => {
		render(<CommandPalette open setOpen={vi.fn()} />, { wrapper: Store });

		expect(resultsProps().actions).toEqual([]);
	});
});
