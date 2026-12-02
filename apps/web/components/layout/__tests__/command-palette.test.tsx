// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { CommandPaletteCommands } from "@workspace/client/lib/features/command-palette/facade";
import type { AppCommandPaletteProps, AppCommandPaletteQuickAction } from "@workspace/ui/components/app-command-palette";
import type { PaletteRecentSearch } from "@workspace/ui/lib/palette/types";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPalette } from "@/components/layout/command-palette";
import CommandPaletteClientOnly from "@/components/layout/command-palette.client-only";
import { WEB_PALETTE_ITEMS } from "@/lib/palette/nav-items";
import { ROUTES } from "@/lib/routes";

interface PaletteState {
	canAccess: (href: string) => boolean;
	recentSearches: readonly PaletteRecentSearch[];
	pinnedUrls: readonly string[];
}

const state = vi.hoisted((): PaletteState => ({
	canAccess: (): boolean => true,
	recentSearches: [],
	pinnedUrls: [],
}));

const { palette, push, toggleTheme, recordRecentSearch, togglePin } = vi.hoisted(() => ({
	palette: vi.fn<(props: AppCommandPaletteProps) => void>(),
	push: vi.fn<(href: string) => void>(),
	toggleTheme: vi.fn<() => void>(),
	recordRecentSearch: vi.fn<CommandPaletteCommands["recordRecentSearch"]>(),
	togglePin: vi.fn<CommandPaletteCommands["togglePin"]>(),
}));

// The shared palette is specified in @workspace/ui; here only what this app hands it is under test.
vi.mock("@workspace/ui/components/app-command-palette", () => ({
	AppCommandPalette: (props: AppCommandPaletteProps): React.JSX.Element => {
		palette(props);
		return <p>palette</p>;
	},
}));
vi.mock("@workspace/ui/hooks/use-theme-toggle", () => ({ useThemeToggle: (): object => ({ toggleTheme }) }));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@/contexts/identity/components/route-access-guard", () => ({ useCanAccessWebPath: (): ((href: string) => boolean) => state.canAccess }));
vi.mock("@workspace/client/lib/features/command-palette/facade", () => ({
	useCommandPaletteRecentSearches: (): readonly PaletteRecentSearch[] => state.recentSearches,
	useCommandPalettePinnedUrls: (): readonly string[] => state.pinnedUrls,
	useCommandPaletteCommands: (): object => ({ recordRecentSearch, togglePin }),
}));

/** The props of the palette's latest render. */
function paletteProps(): AppCommandPaletteProps {
	const [props] = palette.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the palette was not rendered");
	}
	return props;
}

function quickAction(id: string): AppCommandPaletteQuickAction {
	const action = paletteProps().quickActions.find((entry) => entry.id === id);
	if (action === undefined) {
		throw new Error(`no quick action "${id}"`);
	}
	return action;
}

const RECENT: PaletteRecentSearch = {
	title: "My wallet",
	url: ROUTES.dashboard.wallet,
	section: "Wallet",
};

beforeEach((): void => {
	state.canAccess = (): boolean => true;
	state.recentSearches = [];
	state.pinnedUrls = [];
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("CommandPalette", () => {
	it("hands the shared palette this app's pages, the stored recents and pins, and the store's commands", () => {
		state.recentSearches = [RECENT];
		state.pinnedUrls = [ROUTES.dashboard.wallet];
		render(<CommandPalette />);

		const props = paletteProps();
		expect(props.title).toMatch(/^Search /u);
		expect(props.searchableItems).toEqual(WEB_PALETTE_ITEMS);
		expect(props.recentSearches).toEqual([RECENT]);
		expect(props.pinnedUrls).toEqual([ROUTES.dashboard.wallet]);
		expect(props.onAddRecent).toBe(recordRecentSearch);
		expect(props.onTogglePinned).toBe(togglePin);
		// Uncontrolled: no open state is forced on the palette.
		expect("open" in props).toBe(false);
		expect("setOpen" in props).toBe(false);
	});

	it("offers only the pages the session may open", () => {
		state.canAccess = (href: string): boolean => href !== ROUTES.dashboard.account;
		render(<CommandPalette />);

		const urls = paletteProps().searchableItems.map((item) => item.url);
		expect(urls).not.toContain(ROUTES.dashboard.account);
		expect(urls).toContain(ROUTES.dashboard.wallet);
	});

	it("opens a chosen page through the progress router", () => {
		render(<CommandPalette />);

		paletteProps().onNavigate(ROUTES.dashboard.tier);

		expect(push).toHaveBeenCalledWith(ROUTES.dashboard.tier);
	});

	it("forwards the layout's open state when it controls the palette", () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<CommandPalette open setOpen={setOpen} />);

		expect(paletteProps()).toMatchObject({ open: true, setOpen });
	});
});

describe("CommandPalette: quick actions", () => {
	it("switches the theme and closes the palette", () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<CommandPalette open setOpen={setOpen} />);

		quickAction("toggle-theme").run();

		expect(setOpen).toHaveBeenCalledWith(false);
		expect(toggleTheme).toHaveBeenCalledTimes(1);
	});

	it("still switches the theme when nothing controls the palette's open state", () => {
		render(<CommandPalette />);

		quickAction("toggle-theme").run();

		expect(toggleTheme).toHaveBeenCalledTimes(1);
	});

	it("goes to the marketplace and closes the palette", () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<CommandPalette open setOpen={setOpen} />);

		quickAction("browse-rewards").run();

		expect(push).toHaveBeenCalledWith(ROUTES.dashboard.browse);
		expect(setOpen).toHaveBeenCalledWith(false);
	});

	it("offers only the theme switch when the session may not browse rewards", () => {
		state.canAccess = (href: string): boolean => href !== ROUTES.dashboard.browse;
		render(<CommandPalette />);

		expect(paletteProps().quickActions.map((action) => action.id)).toEqual(["toggle-theme"]);
	});
});

describe("CommandPaletteClientOnly", () => {
	it("loads the palette on the client and passes the layout's props through", async () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<CommandPaletteClientOnly open setOpen={setOpen} />);

		expect(await screen.findByText("palette")).toBeTruthy();
		await waitFor((): void => {
			expect(paletteProps()).toMatchObject({ open: true, setOpen });
		});
	});
});
