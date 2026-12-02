// @vitest-environment jsdom
// The combobox root's behaviour: a multiple pick past `maxSelected` is refused and reported, typing is debounced (each
// keystroke restarting the wait, a pending wait dropped on unmount) or passed straight through, the popup opens on its
// own state from the shortcut and the imperative handle, a controlled popup only reports, and an unreadable shortcut
// is ignored.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList, type ComboboxRef } from "../combobox";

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

function noScroll(): void {
	// jsdom has no layout
}

const FRUITS: readonly string[] = ["Apple", "Banana", "Cherry"];

function renderFruit(fruit: string): React.ReactNode {
	return (
		<ComboboxItem key={fruit} value={fruit}>
			{fruit}
		</ComboboxItem>
	);
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: noScroll });
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function pick(name: string): void {
	const option = screen.getByRole("option", { name });
	fireEvent.pointerDown(option, { pointerType: "mouse" });
	fireEvent.click(option);
}

describe("Combobox root behaviour", () => {
	it("refuses a pick past maxSelected and reports the cap", () => {
		const onMaxSelectedReached = vi.fn<(max: number) => void>();
		const onValueChange = vi.fn<(value: string[]) => void>();
		render(
			<Combobox<string, true> items={FRUITS} multiple defaultOpen maxSelected={1} onMaxSelectedReached={onMaxSelectedReached} onValueChange={onValueChange}>
				<ComboboxInput aria-label="Fruit" />
				<ComboboxContent>
					<ComboboxList>{FRUITS.map(renderFruit)}</ComboboxList>
				</ComboboxContent>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);

		pick("Apple");
		pick("Banana");

		expect(onValueChange).toHaveBeenCalledTimes(1);
		expect(onMaxSelectedReached).toHaveBeenCalledWith(1);
	});

	it("debounces typing, restarting the wait on each keystroke and dropping it on unmount", () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const onInputValueChange = vi.fn<(value: string) => void>();
		const { unmount } = render(
			<Combobox<string> items={FRUITS} debounceMs={200} onInputValueChange={onInputValueChange}>
				<ComboboxInput aria-label="Fruit" />
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);
		const input = screen.getByRole("combobox", { name: "Fruit" });

		fireEvent.change(input, { target: { value: "a" } });
		fireEvent.change(input, { target: { value: "ap" } });
		act((): void => {
			vi.advanceTimersByTime(200);
		});
		expect(onInputValueChange).toHaveBeenCalledTimes(1);
		expect(onInputValueChange.mock.lastCall?.at(0)).toBe("ap");

		fireEvent.change(input, { target: { value: "app" } });
		unmount();
		act((): void => {
			vi.advanceTimersByTime(200);
		});
		expect(onInputValueChange).toHaveBeenCalledTimes(1);
	});

	it("passes typing straight through without a debounce", () => {
		const onInputValueChange = vi.fn<(value: string) => void>();
		render(
			<Combobox<string> items={FRUITS} debounceMs={0} onInputValueChange={onInputValueChange}>
				<ComboboxInput aria-label="Fruit" />
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);

		fireEvent.change(screen.getByRole("combobox", { name: "Fruit" }), { target: { value: "b" } });

		expect(onInputValueChange).toHaveBeenCalledTimes(1);
	});

	it("opens from the shortcut and the handle, closes from the handle, and ignores other keys", () => {
		const ref = React.createRef<ComboboxRef>();
		render(
			<Combobox<string> ref={ref} items={FRUITS} shortcut="⌘K">
				<ComboboxInput aria-label="Fruit" />
				<ComboboxContent>
					<ComboboxList>{FRUITS.map(renderFruit)}</ComboboxList>
				</ComboboxContent>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);
		const input = screen.getByRole("combobox", { name: "Fruit" });

		fireEvent.keyDown(window, { key: "j", metaKey: true });
		expect(input.getAttribute("aria-expanded")).toBe("false");
		fireEvent.keyDown(window, { key: "k", metaKey: true });
		expect(input.getAttribute("aria-expanded")).toBe("true");

		act((): void => {
			ref.current?.close();
		});
		expect(input.getAttribute("aria-expanded")).toBe("false");
		act((): void => {
			ref.current?.open();
		});
		expect(input.getAttribute("aria-expanded")).toBe("true");
	});

	it("only reports open changes when the popup is controlled, and ignores an unreadable shortcut", () => {
		const ref = React.createRef<ComboboxRef>();
		const onOpenChange = vi.fn<(open: boolean) => void>();
		render(
			<Combobox<string> ref={ref} items={FRUITS} open={false} onOpenChange={onOpenChange} shortcut="">
				<ComboboxInput aria-label="Fruit" />
				<ComboboxContent>
					<ComboboxList>{FRUITS.map(renderFruit)}</ComboboxList>
				</ComboboxContent>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);
		const input = screen.getByRole("combobox", { name: "Fruit" });

		act((): void => {
			ref.current?.open();
			ref.current?.close();
		});
		fireEvent.keyDown(input, { key: "ArrowDown" });

		expect(input.getAttribute("aria-expanded")).toBe("false");
		expect(onOpenChange).toHaveBeenCalledWith(true, expect.anything());
	});
});
