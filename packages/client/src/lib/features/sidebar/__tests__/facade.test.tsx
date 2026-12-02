// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { SidebarTrigger } from "@workspace/ui/components/sidebar";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SidebarStoreProvider, useSidebarCommands, useSidebarExpandedItems, useSidebarIsOpen, useSidebarSearchQuery, useSidebarSectionOrder, pathnameOf } from "../facade";
import { StoreBoundAppPanelShell } from "../store-bound-panel-shell";

const STORAGE_KEY = "test-sidebar-state";
const PATHNAME = "/dashboard/wallet";
const AUTO_EXPANDED: Readonly<Record<string, boolean>> = { rewards: true };

function wrapper({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return (
		<SidebarStoreProvider storageKey={STORAGE_KEY} devtoolsName="Sidebar · test">
			{children}
		</SidebarStoreProvider>
	);
}

interface SidebarProbe {
	readonly isOpen: boolean;
	readonly expandedItems: Readonly<Record<string, boolean>>;
	readonly searchQuery: string;
	readonly commands: ReturnType<typeof useSidebarCommands>;
}

function useSidebarProbe(): SidebarProbe {
	return {
		isOpen: useSidebarIsOpen(),
		expandedItems: useSidebarExpandedItems(PATHNAME, AUTO_EXPANDED),
		searchQuery: useSidebarSearchQuery(),
		commands: useSidebarCommands(),
	};
}

beforeEach((): void => {
	window.localStorage.clear();
});

afterEach((): void => {
	cleanup();
	window.localStorage.clear();
	vi.unstubAllGlobals();
});

describe("sidebar facade", () => {
	it("exposes state through narrow hooks and changes it through commands", () => {
		const { result } = renderHook(useSidebarProbe, { wrapper });

		act(() => {
			result.current.commands.toggle();
			result.current.commands.setItemExpanded(PATHNAME, "wallet", true);
			result.current.commands.setItemExpanded(PATHNAME, "rewards", false);
			result.current.commands.setSearchQuery("rew");
		});

		expect(result.current).toMatchObject({ isOpen: false, expandedItems: { rewards: false, wallet: true }, searchQuery: "rew" });
	});

	it("moves a section up or down in the reader's own order, and clears the search", () => {
		const keys = ["main", "rewards", "settings"];
		const { result } = renderHook(() => ({ order: useSidebarSectionOrder(), search: useSidebarSearchQuery(), commands: useSidebarCommands() }), { wrapper });
		expect(result.current.order).toBeNull();

		act(() => {
			result.current.commands.moveSectionDown("main", keys);
		});
		expect(result.current.order).toEqual(["rewards", "main", "settings"]);

		act(() => {
			result.current.commands.moveSectionUp("settings", ["rewards", "main", "settings"]);
			result.current.commands.setSearchQuery("rew");
			result.current.commands.clearSearch();
		});
		expect(result.current.order).toEqual(["rewards", "settings", "main"]);
		expect(result.current.search).toBe("");
	});

	it("keeps command identities stable across renders", () => {
		const { result, rerender } = renderHook(useSidebarCommands, { wrapper });
		const first = result.current;

		rerender();

		expect(result.current).toBe(first);
	});

	it("restores saved preferences after mount and saves changes back — never the manual expansions", () => {
		const saved = { isOpen: false, sectionOrder: ["Rewards"] };
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 2, snapshot: saved }));

		const { result } = renderHook(useSidebarProbe, { wrapper });
		expect(result.current).toMatchObject({ isOpen: false, expandedItems: { rewards: true } });

		act(() => {
			result.current.commands.open();
			result.current.commands.setItemExpanded(PATHNAME, "wallet", true);
		});
		expect(window.localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify({ schemaVersion: 2, snapshot: { ...saved, isOpen: true } }));
	});

	it("closes the branches opened by hand when a link to the page already shown is followed, keeping the route's", () => {
		const { result } = renderHook(useSidebarProbe, { wrapper });

		act(() => {
			result.current.commands.setItemExpanded(PATHNAME, "wallet", true);
			result.current.commands.setItemExpanded(PATHNAME, "rewards", false);
		});
		expect(result.current.expandedItems).toEqual({ rewards: false, wallet: true });

		act(() => {
			result.current.commands.followLink(PATHNAME, `${PATHNAME}?tab=all#top`);
		});
		expect(result.current.expandedItems).toEqual(AUTO_EXPANDED);
	});

	it("keeps a branch opened by hand while its link's page loads, and drops it once the route has changed", () => {
		function useNavigatingProbe(pathname: string): { readonly expandedItems: Readonly<Record<string, boolean>>; readonly commands: ReturnType<typeof useSidebarCommands> } {
			return { expandedItems: useSidebarExpandedItems(pathname, AUTO_EXPANDED), commands: useSidebarCommands() };
		}
		const { result, rerender } = renderHook(({ pathname }: { readonly pathname: string }) => useNavigatingProbe(pathname), {
			wrapper,
			initialProps: { pathname: PATHNAME },
		});

		act(() => {
			result.current.commands.setItemExpanded(PATHNAME, "wallet", true);
		});
		// Following a child link of the opened branch: the branch must not fold away before the page changes.
		act(() => {
			result.current.commands.followLink(PATHNAME, "/dashboard/wallet/history");
		});
		expect(result.current.expandedItems).toEqual({ ...AUTO_EXPANDED, wallet: true });

		rerender({ pathname: "/dashboard/wallet/history" });
		rerender({ pathname: PATHNAME });
		expect(result.current.expandedItems).toEqual(AUTO_EXPANDED);
	});

	it("applies a page's manual choices on that page only, and drops them once the route changes", () => {
		function useNavigatingProbe(pathname: string): { readonly expandedItems: Readonly<Record<string, boolean>>; readonly commands: ReturnType<typeof useSidebarCommands> } {
			return { expandedItems: useSidebarExpandedItems(pathname, AUTO_EXPANDED), commands: useSidebarCommands() };
		}
		const { result, rerender } = renderHook(({ pathname }: { readonly pathname: string }) => useNavigatingProbe(pathname), {
			wrapper,
			initialProps: { pathname: PATHNAME },
		});

		act(() => {
			result.current.commands.setItemExpanded(PATHNAME, "rewards", false);
		});
		expect(result.current.expandedItems).toEqual({ rewards: false });

		rerender({ pathname: "/dashboard/other" });
		expect(result.current.expandedItems).toEqual({ rewards: true });

		// Back on the first page, its old choices are gone: they were dropped when the route changed.
		rerender({ pathname: PATHNAME });
		expect(result.current.expandedItems).toEqual({ rewards: true });
	});

	it("gives each provider its own store", () => {
		const first = renderHook(useSidebarProbe, { wrapper });
		const second = renderHook(useSidebarProbe, { wrapper });

		act(() => {
			first.result.current.commands.close();
		});

		expect(second.result.current.isOpen).toBe(true);
	});

	it("fails loudly outside its provider", () => {
		expect(() => renderHook(useSidebarIsOpen)).toThrow(/Sidebar store is missing/u);
	});
});

describe("sidebar open state across a reload", () => {
	const COOKIE = `${STORAGE_KEY}-open`;

	function clearCookie(): void {
		document.cookie = `${COOKIE}=; path=/; max-age=0`;
	}

	function cookieValue(): string | undefined {
		return new RegExp(`(?:^|; )${COOKIE}=(?<value>[^;]*)`).exec(document.cookie)?.groups?.value;
	}

	beforeEach((): void => {
		clearCookie();
	});

	afterEach((): void => {
		clearCookie();
	});

	it("starts from the open state the server rendered, so the first paint matches it", () => {
		function collapsedWrapper({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
			return (
				<SidebarStoreProvider storageKey={STORAGE_KEY} devtoolsName="Sidebar · test" initialIsOpen={false}>
					{children}
				</SidebarStoreProvider>
			);
		}
		const firstRenders: boolean[] = [];
		renderHook(
			(): void => {
				firstRenders.push(useSidebarIsOpen());
			},
			{ wrapper: collapsedWrapper },
		);

		expect(firstRenders.at(0)).toBe(false);
	});

	it("keeps the cookie the server reads equal to the open state, from mount and on every change", () => {
		const { result } = renderHook(useSidebarProbe, { wrapper });
		expect(cookieValue()).toBe("true");

		act(() => {
			result.current.commands.toggle();
		});
		expect(cookieValue()).toBe("false");

		act(() => {
			result.current.commands.toggle();
		});
		expect(cookieValue()).toBe("true");
	});
});

describe("pathnameOf", () => {
	it("is a sidebar link's path, without its query or fragment", () => {
		expect(pathnameOf("/dashboard/wallet")).toBe("/dashboard/wallet");
		expect(pathnameOf("/dashboard/wallet?tab=all")).toBe("/dashboard/wallet");
		expect(pathnameOf("/dashboard/wallet#history")).toBe("/dashboard/wallet");
	});
});

describe("StoreBoundAppPanelShell", () => {
	function ShellWithProbe(): React.JSX.Element {
		const isOpen = useSidebarIsOpen();
		return (
			<StoreBoundAppPanelShell
				sidebar={<nav aria-label="Menu" />}
				topbar={
					<>
						<SidebarTrigger />
						<p>{isOpen ? "sidebar open" : "sidebar closed"}</p>
					</>
				}>
				<p>page</p>
			</StoreBoundAppPanelShell>
		);
	}

	it("opens and closes the sidebar through the store", () => {
		// A desktop-width screen (jsdom has no `matchMedia`): the shell's toggle collapses the side panel.
		vi.stubGlobal("matchMedia", (media: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
			matches: false,
			media,
			addEventListener: (): void => undefined,
			removeEventListener: (): void => undefined,
		}));
		render(
			<UiKitTestProviders>
				<SidebarStoreProvider storageKey={STORAGE_KEY} devtoolsName="Sidebar · test">
					<ShellWithProbe />
				</SidebarStoreProvider>
			</UiKitTestProviders>,
		);
		const toggle = (): HTMLElement => {
			const [button] = screen.getAllByRole("button", { name: /sidebar/iu });
			if (button === undefined) {
				throw new Error("The shell has no sidebar toggle");
			}
			return button;
		};

		expect(screen.getByText("sidebar open")).toBeTruthy();
		fireEvent.click(toggle());
		expect(screen.getByText("sidebar closed")).toBeTruthy();
		fireEvent.click(toggle());
		expect(screen.getByText("sidebar open")).toBeTruthy();
	});
});
