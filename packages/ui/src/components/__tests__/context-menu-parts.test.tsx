// @vitest-environment jsdom
// Every context-menu part, opened by a right click: a labelled group, plain, checkbox and radio items, a separator,
// a shortcut hint and a submenu that opens beside its trigger; checking and picking report their new state.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	ContextMenu,
	ContextMenuCheckboxItem,
	ContextMenuContent,
	ContextMenuGroup,
	ContextMenuItem,
	ContextMenuLabel,
	ContextMenuRadioGroup,
	ContextMenuRadioItem,
	ContextMenuSeparator,
	ContextMenuShortcut,
	ContextMenuSub,
	ContextMenuSubContent,
	ContextMenuSubTrigger,
	ContextMenuTrigger,
} from "../context-menu";

class ResizeObserverStub {
	public observe(): void {
		return;
	}
	public unobserve(): void {
		return;
	}
	public disconnect(): void {
		return;
	}
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("ContextMenu parts", () => {
	it("opens on a right click with every part, and reports checks and picks", () => {
		const onCheckedChange = vi.fn<(checked: boolean) => void>();
		const onValueChange = vi.fn<(value: string) => void>();
		render(
			<ContextMenu>
				<ContextMenuTrigger>Right-click here</ContextMenuTrigger>
				<ContextMenuContent>
					<ContextMenuGroup>
						<ContextMenuLabel inset>Board</ContextMenuLabel>
						<ContextMenuItem>
							Copy
							<ContextMenuShortcut>⌘C</ContextMenuShortcut>
						</ContextMenuItem>
						<ContextMenuCheckboxItem checked={false} onCheckedChange={onCheckedChange}>
							Show grid
						</ContextMenuCheckboxItem>
					</ContextMenuGroup>
					<ContextMenuSeparator />
					<ContextMenuRadioGroup value="compact" onValueChange={onValueChange}>
						<ContextMenuRadioItem value="compact">Compact</ContextMenuRadioItem>
						<ContextMenuRadioItem value="roomy">Roomy</ContextMenuRadioItem>
					</ContextMenuRadioGroup>
					<ContextMenuSub>
						<ContextMenuSubTrigger inset>Share</ContextMenuSubTrigger>
						<ContextMenuSubContent>
							<ContextMenuItem>By link</ContextMenuItem>
						</ContextMenuSubContent>
					</ContextMenuSub>
				</ContextMenuContent>
			</ContextMenu>,
			{ wrapper: UiKitTestProviders },
		);

		act((): void => {
			fireEvent.contextMenu(screen.getByText("Right-click here"), { clientX: 10, clientY: 10 });
		});
		expect(screen.getByText("Board")).toBeTruthy();
		expect(screen.getByText("⌘C")).toBeTruthy();

		fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Show grid" }));
		expect(onCheckedChange).toHaveBeenCalledWith(true, expect.anything());

		act((): void => {
			fireEvent.contextMenu(screen.getByText("Right-click here"), { clientX: 10, clientY: 10 });
		});
		fireEvent.click(screen.getByRole("menuitemradio", { name: "Roomy" }));
		expect(onValueChange).toHaveBeenCalledWith("roomy", expect.anything());

		act((): void => {
			fireEvent.contextMenu(screen.getByText("Right-click here"), { clientX: 10, clientY: 10 });
		});
		const share = screen.getByRole("menuitem", { name: "Share" });
		act((): void => {
			fireEvent.keyDown(share, { key: "ArrowRight" });
		});
		expect(screen.getByText("By link")).toBeTruthy();
	});
});
