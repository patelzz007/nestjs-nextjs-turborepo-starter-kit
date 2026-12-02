// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { CommandPaletteCommands } from "@workspace/client/lib/features/command-palette/facade";
import type { AppCommandPaletteProps, AppCommandPaletteQuickAction } from "@workspace/ui/components/app-command-palette";
import type { PaletteRecentSearch } from "@workspace/ui/lib/palette/types";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MerchantCommandPalette } from "@/components/layout/merchant-command-palette";
import MerchantCommandPaletteClientOnly from "@/components/layout/merchant-command-palette.client-only";
import type { MerchantEnrollmentLock } from "@/contexts/identity/lib/enrollment";
import { TEST_ORG_SLUG } from "@/testing/authorization";

interface PaletteState {
	can: boolean;
	lock: MerchantEnrollmentLock;
	recentSearches: readonly PaletteRecentSearch[];
	pinnedUrls: readonly string[];
}

const state = vi.hoisted((): PaletteState => ({ can: true, lock: { isLocked: false, enrollmentReason: null, disabledTooltip: "" }, recentSearches: [], pinnedUrls: [] }));

const { palette, push, toggleTheme, toastInfo, recordRecentSearch, togglePin } = vi.hoisted(() => ({
	palette: vi.fn<(props: AppCommandPaletteProps) => void>(),
	push: vi.fn<(href: string) => void>(),
	toggleTheme: vi.fn<() => void>(),
	toastInfo: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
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
vi.mock("@workspace/client/lib/contexts/authorization", () => ({ useAbility: (): object => ({ can: (): boolean => state.can }) }));
vi.mock("@workspace/client/lib/contexts/feature-flags", () => ({ useEnabledFeatureFlags: (): readonly string[] => [] }));
vi.mock("@/contexts/identity/lib/enrollment", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/contexts/identity/lib/enrollment")>()),
	useMerchantEnrollmentLock: (): MerchantEnrollmentLock => state.lock,
}));
vi.mock("@/contexts/tenancy/lib/tenant/use-tenant-slug", () => ({ useTenantSlug: (): string => TEST_ORG_SLUG }));
vi.mock("@/contexts/tenancy/lib/tenant/use-tenant-path", () => ({ useTenantPath: (path: string): string => `/t/${TEST_ORG_SLUG}${path}` }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, info: toastInfo } };
});
vi.mock("@workspace/client/lib/features/command-palette/facade", () => ({
	useCommandPaletteRecentSearches: (): readonly PaletteRecentSearch[] => state.recentSearches,
	useCommandPalettePinnedUrls: (): readonly string[] => state.pinnedUrls,
	useCommandPaletteCommands: (): object => ({ recordRecentSearch, togglePin }),
}));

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

beforeEach((): void => {
	state.can = true;
	state.lock = { isLocked: false, enrollmentReason: null, disabledTooltip: "" };
	state.recentSearches = [];
	state.pinnedUrls = ["/rewards"];
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantCommandPalette", () => {
	it("hands the shared palette the member's pages, the stored recents and pins, and the store's commands", () => {
		render(<MerchantCommandPalette />);

		const props = paletteProps();
		expect(props.title).toBe("Search Merchant Portal");
		expect(props.searchableItems.map((item) => item.url)).toEqual(expect.arrayContaining(["/dashboard", "/rewards"]));
		expect(props.pinnedUrls).toEqual(["/rewards"]);
		expect(props.onAddRecent).toBe(recordRecentSearch);
		expect(props.onTogglePinned).toBe(togglePin);
		expect("open" in props).toBe(false);
	});

	it("opens a chosen page under the store's path and closes", () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<MerchantCommandPalette open setOpen={setOpen} />);

		paletteProps().onNavigate("/rewards");

		expect(push).toHaveBeenCalledWith(`/t/${TEST_ORG_SLUG}/rewards`);
		expect(setOpen).toHaveBeenCalledWith(false);
		expect(paletteProps()).toMatchObject({ open: true, setOpen });
	});

	it("switches the theme, and opens the rewards, closing the palette each time", () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<MerchantCommandPalette open setOpen={setOpen} />);

		quickAction("toggle-theme").run();
		quickAction("open-rewards").run();

		expect(toggleTheme).toHaveBeenCalledTimes(1);
		expect(push).toHaveBeenCalledWith(`/t/${TEST_ORG_SLUG}/rewards`);
		expect(setOpen.mock.calls).toEqual([[false], [false]]);
	});

	it("still runs its actions when nothing controls its open state", () => {
		render(<MerchantCommandPalette />);

		quickAction("toggle-theme").run();

		expect(toggleTheme).toHaveBeenCalledTimes(1);
	});

	it("offers no rewards shortcut to a role that cannot read rewards", () => {
		state.can = false;
		render(<MerchantCommandPalette />);

		expect(paletteProps().quickActions.map((action) => action.id)).toEqual(["toggle-theme"]);
	});
});

describe("MerchantCommandPalette: while account setup is pending", () => {
	beforeEach((): void => {
		state.lock = { isLocked: true, enrollmentReason: "email_verification", disabledTooltip: "Verify your email to access this page" };
	});

	it("offers only the account pages, and no rewards shortcut", () => {
		render(<MerchantCommandPalette />);

		const urls = paletteProps().searchableItems.map((item) => item.url);
		expect(urls.length).toBeGreaterThan(0);
		expect(urls.every((url) => url.startsWith("/account"))).toBe(true);
		expect(paletteProps().quickActions.map((action) => action.id)).toEqual(["toggle-theme"]);
	});

	it("sends a locked page to the account page and says why", () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<MerchantCommandPalette open setOpen={setOpen} />);

		paletteProps().onNavigate("/rewards");

		expect(toastInfo).toHaveBeenCalledWith({ title: "Account setup required", description: "Verify your email to access this page" });
		expect(push).toHaveBeenCalledWith(`/t/${TEST_ORG_SLUG}/account`);
		expect(setOpen).toHaveBeenCalledWith(false);
	});

	it("still opens the account page itself", () => {
		render(<MerchantCommandPalette />);

		paletteProps().onNavigate("/account");

		expect(toastInfo).not.toHaveBeenCalled();
		expect(push).toHaveBeenCalledWith(`/t/${TEST_ORG_SLUG}/account`);
	});
});

describe("MerchantCommandPaletteClientOnly", () => {
	it("loads the palette on the client and passes the layout's props through", async () => {
		const setOpen = vi.fn<(open: boolean) => void>();
		render(<MerchantCommandPaletteClientOnly open setOpen={setOpen} />);

		expect(await screen.findByText("palette")).toBeTruthy();
		await waitFor((): void => {
			expect(paletteProps()).toMatchObject({ open: true, setOpen });
		});
	});
});
