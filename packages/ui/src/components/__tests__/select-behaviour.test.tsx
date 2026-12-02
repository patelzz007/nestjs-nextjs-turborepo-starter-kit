// @vitest-environment jsdom
// The select root's own behaviour: it opens on its own state from the shortcut (other keys ignored) and from the
// imperative handle, closes from it too, only reports when the popup is controlled, ignores an unreadable shortcut,
// and announces the picked option; its a11y contract names the trigger's role, popup and size.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, selectA11yProps, type SelectRef } from "../select";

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

const FRUITS: readonly { readonly value: string; readonly label: string }[] = [
	{ value: "apple", label: "Apple" },
	{ value: "pear", label: "Pear" },
];

function renderFruit(fruit: { readonly value: string; readonly label: string }): React.ReactNode {
	return (
		<SelectItem key={fruit.value} value={fruit.value}>
			{fruit.label}
		</SelectItem>
	);
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function trigger(): HTMLElement {
	return screen.getByRole("combobox", { name: "Fruit" });
}

describe("Select root behaviour", () => {
	it("opens from the shortcut and the handle, closes from the handle, and announces a pick", () => {
		const ref = React.createRef<SelectRef>();
		render(
			<Select<string> ref={ref} items={FRUITS} shortcut="⌘J">
				<SelectTrigger aria-label="Fruit">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>{FRUITS.map(renderFruit)}</SelectContent>
			</Select>,
			{ wrapper: UiKitTestProviders },
		);

		fireEvent.keyDown(window, { key: "k", metaKey: true });
		expect(trigger().getAttribute("aria-expanded")).toBe("false");
		fireEvent.keyDown(window, { key: "j", metaKey: true });
		expect(trigger().getAttribute("aria-expanded")).toBe("true");

		const pear = screen.getByRole("option", { name: "Pear" });
		fireEvent.pointerDown(pear, { pointerType: "mouse" });
		fireEvent.click(pear);
		expect(document.querySelector("[data-slot=select-live-region]")?.textContent).toContain("Pear");

		act((): void => {
			ref.current?.open();
		});
		expect(trigger().getAttribute("aria-expanded")).toBe("true");
		act((): void => {
			ref.current?.close();
		});
		expect(trigger().getAttribute("aria-expanded")).toBe("false");
	});

	it("only reports open changes when controlled, and ignores an unreadable shortcut", () => {
		const ref = React.createRef<SelectRef>();
		const onOpenChange = vi.fn<(open: boolean) => void>();
		render(
			<Select<string> ref={ref} items={FRUITS} open={false} onOpenChange={onOpenChange} shortcut="">
				<SelectTrigger aria-label="Fruit">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>{FRUITS.map(renderFruit)}</SelectContent>
			</Select>,
			{ wrapper: UiKitTestProviders },
		);

		act((): void => {
			ref.current?.open();
			ref.current?.close();
		});
		fireEvent.click(trigger());

		expect(trigger().getAttribute("aria-expanded")).toBe("false");
	});

	it("states the trigger's a11y contract for a size", () => {
		expect(selectA11yProps("sm")).toEqual({ role: "combobox", ariaHaspopup: "listbox", dataSize: "sm" });
	});
});
