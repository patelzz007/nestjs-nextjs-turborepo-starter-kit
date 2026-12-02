// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { DirectionProvider } from "@base-ui/react/direction-provider";
import { CascaderAction, CascaderFooter, groupCascaderActionRuns, useCascaderHasActions } from "../cascader-footer";
import { CascaderItems } from "../cascader-item";
import { CascaderList } from "../cascader";
import { openPicker, pressKey, PRODUCE, ProducePicker, searchField, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import type { CascaderActionItem } from "../cascader-types";

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function panelWithFooter(footer: React.ReactNode): React.JSX.Element {
	return (
		<>
			<CascaderList>
				<CascaderItems />
			</CascaderList>
			{footer}
		</>
	);
}

describe("CascaderFooter", (): void => {
	it("renders the root's actions as named commands and runs them", (): void => {
		const create = vi.fn();
		const actions: readonly CascaderActionItem[] = [{ value: "create", label: "Create produce", onSelect: create }];
		render(<ProducePicker items={PRODUCE} actions={actions} panelChildren={panelWithFooter(<CascaderFooter />)} />, { wrapper: UiKitTestProviders });
		openPicker();
		expect(screen.getByRole("toolbar", { name: "Actions" })).toBeTruthy();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Create produce" }));
		});
		expect(create).toHaveBeenCalledTimes(1);
	});

	it("hands focus from the last row to the footer and back to the field", (): void => {
		const footer = (
			<CascaderFooter>
				<CascaderAction>Manage</CascaderAction>
			</CascaderFooter>
		);
		render(<ProducePicker items={PRODUCE} panelChildren={panelWithFooter(footer)} />, { wrapper: UiKitTestProviders });
		openPicker();
		pressKey("ArrowDown");
		pressKey("ArrowDown");
		pressKey("ArrowDown");
		pressKey("ArrowDown");
		const manage = screen.getByRole("button", { name: "Manage" });
		expect(document.activeElement).toBe(manage);
		act((): void => {
			fireEvent.keyDown(manage, { key: "ArrowDown" });
		});
		expect(document.activeElement).toBe(searchField());
	});

	it("keeps a disabled command focusable and inert", (): void => {
		const onSelect = vi.fn();
		const ref = React.createRef<HTMLButtonElement>();
		render(
			<ProducePicker
				items={PRODUCE}
				defaultOpen
				panelChildren={
					<CascaderFooter>
						<CascaderAction ref={ref} disabled onSelect={onSelect} className="custom-action">
							Locked
						</CascaderAction>
					</CascaderFooter>
				}
			/>,
			{ wrapper: UiKitTestProviders },
		);
		expect(ref.current?.getAttribute("aria-disabled")).toBe("true");
		expect(ref.current?.hasAttribute("disabled")).toBe(false);
		expect(ref.current?.className).toContain("custom-action");
		act((): void => {
			ref.current?.click();
		});
		expect(onSelect).not.toHaveBeenCalled();

		// The two keys a button activates on are swallowed; any other key is left alone.
		const keys: readonly (readonly [string, boolean])[] = [
			["Enter", true],
			[" ", true],
			["ArrowDown", false],
		];
		for (const [name, swallowed] of keys) {
			const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
			act((): void => {
				ref.current?.dispatchEvent(event);
			});
			expect(event.defaultPrevented).toBe(swallowed);
		}
	});

	it("opens a submenu with the left arrow right to left, and says whether there are actions", (): void => {
		const actions: readonly CascaderActionItem[] = [{ value: "import", label: "Import", items: [{ value: "csv", label: "From CSV" }] }];
		const answers: boolean[] = [];
		function HasActions(): null {
			answers.push(useCascaderHasActions());
			return null;
		}
		render(
			<DirectionProvider direction="rtl">
				<ProducePicker
					items={PRODUCE}
					actions={actions}
					panelChildren={panelWithFooter(
						<>
							<CascaderFooter />
							<HasActions />
						</>,
					)}
				/>
			</DirectionProvider>,
			{ wrapper: UiKitTestProviders },
		);
		openPicker();
		act((): void => {
			fireEvent.keyDown(screen.getByRole("button", { name: /Import/ }), { key: "ArrowLeft" });
		});
		const menu = screen.getByRole("menu", { name: /Import/ });
		act((): void => {
			fireEvent.keyDown(menu, { key: "ArrowRight" });
		});
		expect(menu.hasAttribute("data-closed")).toBe(true);
		expect(answers.at(-1)).toBe(true);
	});

	it("opens a submenu with the opening arrow, and one Escape closes only the flyout", (): void => {
		const onOpenChange = vi.fn();
		const importCsv = vi.fn();
		const actions: readonly CascaderActionItem[] = [{ value: "import", label: "Import", items: [{ value: "csv", label: "From CSV", onSelect: importCsv }] }];
		render(<ProducePicker items={PRODUCE} actions={actions} onOpenChange={onOpenChange} panelChildren={panelWithFooter(<CascaderFooter />)} />, {
			wrapper: UiKitTestProviders,
		});
		openPicker();
		const trigger = screen.getByRole("button", { name: /Import/ });
		expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
		act((): void => {
			fireEvent.keyDown(trigger, { key: "ArrowRight" });
		});
		const menu = screen.getByRole("menu", { name: /Import/ });
		expect(screen.getByRole("menuitem", { name: "From CSV" })).toBeTruthy();

		onOpenChange.mockClear();
		act((): void => {
			fireEvent.keyDown(menu, { key: "Escape" });
		});
		expect(onOpenChange).not.toHaveBeenCalledWith(false, expect.anything());
	});
});

describe("CascaderFooter submenu keyboard", (): void => {
	/** Three exports (two in a group), a disabled submenu, a plain command with an icon, and an unnamed command. */
	const ACTIONS: readonly CascaderActionItem[] = [
		{
			value: "export",
			label: "Export",
			items: [
				{ value: "csv", label: "CSV" },
				{ value: "pdf", label: "PDF", group: "Documents" },
				{ value: "png", label: "PNG image", group: "Documents" },
			],
		},
		{ label: "Archive", disabled: true, items: [{ label: "Now" }] },
		{ label: "Refresh", icon: <span>↻</span> },
	];

	function key(target: HTMLElement, name: string, init: Omit<KeyboardEventInit, "key"> = {}): void {
		act((): void => {
			fireEvent.keyDown(target, { key: name, ...init });
		});
	}

	function focused(): string {
		return document.activeElement?.textContent.trim() ?? "";
	}

	it("moves through the flyout with the arrows, Home, End and typeahead, and closes it with the closing arrow or Tab", (): void => {
		render(<ProducePicker items={PRODUCE} actions={ACTIONS} panelChildren={panelWithFooter(<CascaderFooter />)} />, { wrapper: UiKitTestProviders });
		openPicker();
		const trigger = screen.getByRole("button", { name: /Export/u });

		key(trigger, "ArrowRight");
		const menu = screen.getByRole("menu", { name: /Export/u });
		// Up from the popup itself (no entry focused yet) lands on the last entry.
		act((): void => {
			menu.focus();
		});
		key(menu, "ArrowUp");
		expect(focused()).toBe("PNG image");
		key(menu, "ArrowDown");
		expect(focused()).toBe("CSV");
		key(menu, "ArrowDown");
		expect(focused()).toBe("PDF");
		key(menu, "End");
		expect(focused()).toBe("PNG image");
		key(menu, "Home");
		expect(focused()).toBe("CSV");
		key(menu, "ArrowUp");
		expect(focused()).toBe("PNG image");
		// Typeahead: one letter cycles through the entries it starts; a held modifier is a shortcut, not a letter.
		key(menu, "p");
		expect(focused()).toBe("PDF");
		key(menu, "x", { ctrlKey: true });
		key(menu, "Shift");
		key(menu, "z");
		expect(focused()).toBe("PDF");

		key(menu, "ArrowLeft");
		// Closing (it plays its exit before it leaves the page), with focus back on its row.
		expect(menu.hasAttribute("data-closed")).toBe(true);
		expect(document.activeElement).toBe(trigger);

		key(trigger, "Enter");
		key(trigger, "ArrowRight");
		const reopened = screen.getAllByRole("menu", { name: /Export/u }).at(-1) ?? menu;
		key(reopened, "Tab");
		expect(document.activeElement).toBe(trigger);
	});

	it("keeps a disabled submenu shut, and walks the footer's commands with the arrows", (): void => {
		render(<ProducePicker items={PRODUCE} actions={ACTIONS} panelChildren={panelWithFooter(<CascaderFooter />)} />, { wrapper: UiKitTestProviders });
		openPicker();
		const archive = screen.getByRole("button", { name: /Archive/u });

		key(archive, "ArrowRight");
		key(archive, "Enter");
		key(archive, " ");
		act((): void => {
			fireEvent.click(archive);
		});
		expect(screen.queryByRole("menu", { name: /Archive/u })).toBeNull();

		// Up and down the strip; up from the first command returns to the search field.
		const exportTrigger = screen.getByRole("button", { name: /Export/u });
		act((): void => {
			exportTrigger.focus();
		});
		key(exportTrigger, "ArrowDown");
		expect(document.activeElement).toBe(archive);
		key(archive, "ArrowUp");
		expect(document.activeElement).toBe(exportTrigger);
		key(exportTrigger, "ArrowUp");
		expect(document.activeElement).toBe(searchField());
		expect(screen.getByRole("button", { name: /Refresh/u }).querySelector("[data-slot=cascader-action-icon]")).not.toBeNull();
	});
});

describe("groupCascaderActionRuns", (): void => {
	it("groups consecutive entries by heading and keeps separated runs apart", (): void => {
		const items: readonly CascaderActionItem[] = [{ label: "A", group: "One" }, { label: "B", group: "One" }, { label: "C" }, { label: "D", group: "One" }];
		expect(groupCascaderActionRuns(items).map((run): string => `${run.group ?? "-"}:${String(run.items.length)}`)).toEqual(["One:2", "-:1", "One:1"]);
	});
});
