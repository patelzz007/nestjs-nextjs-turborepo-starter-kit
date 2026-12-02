// @vitest-environment jsdom
// The footer and its flyouts at their edges. A footer with nothing to show renders nothing; an unnamed command with an
// element label still gets a key; a submenu row draws its icon; the caller's key handlers can veto the row's opening
// key and the flyout's keys; a keyboard open of an empty flyout keeps focus on the popup, whose keys then do nothing;
// typeahead from the popup itself starts at the first entry; a controlled flyout only asks; the hook needs a submenu.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { openPicker, PRODUCE, ProducePicker, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { CascaderList } from "../cascader";
import {
	CascaderAction,
	CascaderFooter,
	CascaderSubmenu,
	CascaderSubmenuContent,
	CascaderSubmenuTrigger,
	groupCascaderActionRuns,
	useCascaderSubmenu,
} from "../cascader-footer";
import { CascaderItems } from "../cascader-item";
import type { CascaderActionItem } from "../cascader-types";

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function renderFooter(footer: React.ReactNode, actions?: readonly CascaderActionItem[]): void {
	render(
		<ProducePicker
			items={PRODUCE}
			actions={actions}
			panelChildren={
				<>
					<CascaderList>
						<CascaderItems />
					</CascaderList>
					{footer}
				</>
			}
		/>,
		{ wrapper: UiKitTestProviders },
	);
	openPicker();
}

function key(target: Element, name: string): void {
	act((): void => {
		fireEvent.keyDown(target, { key: name });
	});
}

function preventDefault(event: React.KeyboardEvent): void {
	event.preventDefault();
}

function flyout(): HTMLElement {
	return screen.getByRole("menu");
}

describe("CascaderFooter edges", (): void => {
	it("renders nothing with neither children nor actions", (): void => {
		renderFooter(<CascaderFooter />);

		expect(screen.queryByRole("toolbar")).toBeNull();
	});

	it("keys an unnamed command whose label is an element by its position", (): void => {
		renderFooter(<CascaderFooter />, [{ label: <span>Pinned</span>, items: [{ label: <span>Inner</span> }] }]);

		expect(screen.getByRole("button", { name: /Pinned/u })).toBeDefined();
	});

	it("records where a run starts", (): void => {
		const first: CascaderActionItem = { label: "A", group: "One" };
		expect(groupCascaderActionRuns([first, { label: "B", group: "One" }]).map((run) => run.first)).toEqual([first]);
	});
});

describe("CascaderSubmenu edges", (): void => {
	it("draws the row's icon, and lets the caller veto its opening key", (): void => {
		renderFooter(
			<CascaderFooter>
				<CascaderSubmenu>
					<CascaderSubmenuTrigger icon={<span data-testid="row-icon" />} onKeyDown={preventDefault}>
						Export
					</CascaderSubmenuTrigger>
					<CascaderSubmenuContent>
						<CascaderAction>CSV</CascaderAction>
					</CascaderSubmenuContent>
				</CascaderSubmenu>
			</CascaderFooter>,
		);
		const row = screen.getByRole("button", { name: /Export/u });
		expect(screen.getByTestId("row-icon")).toBeDefined();

		key(row, "ArrowRight");

		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("keeps focus on an empty flyout opened from the keyboard, where the keys do nothing", (): void => {
		renderFooter(
			<CascaderFooter>
				<CascaderSubmenu>
					<CascaderSubmenuTrigger>Empty</CascaderSubmenuTrigger>
					<CascaderSubmenuContent />
				</CascaderSubmenu>
			</CascaderFooter>,
		);

		key(screen.getByRole("button", { name: /Empty/u }), "ArrowRight");
		const menu = flyout();
		key(menu, "ArrowDown");

		expect(menu.hasAttribute("data-closed")).toBe(false);
	});

	it("lets the caller veto the flyout's keys, and starts typeahead from the popup at the first entry", (): void => {
		renderFooter(
			<CascaderFooter>
				<CascaderSubmenu defaultOpen>
					<CascaderSubmenuTrigger>Export</CascaderSubmenuTrigger>
					<CascaderSubmenuContent>
						<CascaderAction>CSV</CascaderAction>
						<CascaderAction>PDF</CascaderAction>
					</CascaderSubmenuContent>
				</CascaderSubmenu>
				<CascaderSubmenu defaultOpen>
					<CascaderSubmenuTrigger>Vetoed</CascaderSubmenuTrigger>
					<CascaderSubmenuContent onKeyDown={preventDefault}>
						<CascaderAction>Kept</CascaderAction>
					</CascaderSubmenuContent>
				</CascaderSubmenu>
			</CascaderFooter>,
		);
		const [exportMenu, vetoedMenu] = screen.getAllByRole("menu");
		if (exportMenu === undefined || vetoedMenu === undefined) {
			throw new Error("both flyouts should be open");
		}

		act((): void => {
			exportMenu.focus();
		});
		key(exportMenu, "c");
		expect(document.activeElement?.textContent).toBe("CSV");

		act((): void => {
			vetoedMenu.focus();
		});
		key(vetoedMenu, "ArrowDown");
		expect(document.activeElement).toBe(vetoedMenu);
	});

	it("only asks to open when controlled", (): void => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		renderFooter(
			<CascaderFooter>
				<CascaderSubmenu open={false} onOpenChange={onOpenChange}>
					<CascaderSubmenuTrigger>Export</CascaderSubmenuTrigger>
					<CascaderSubmenuContent>
						<CascaderAction>CSV</CascaderAction>
					</CascaderSubmenuContent>
				</CascaderSubmenu>
			</CascaderFooter>,
		);

		key(screen.getByRole("button", { name: /Export/u }), "ArrowRight");

		expect(onOpenChange).toHaveBeenCalledWith(true);
		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("needs a submenu around the hook", (): void => {
		expect((): void => {
			renderHook(useCascaderSubmenu);
		}).toThrow("useCascaderSubmenu must be used within a CascaderSubmenu");
	});
});
