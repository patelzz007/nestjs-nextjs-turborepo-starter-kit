// @vitest-environment jsdom
// The combobox's smaller parts. The value shows through a formatter or custom children; an invalid input says so;
// groups, labels and a collection render the rows; the empty state runs its action only with both a label and a
// handler; chips follow the root's size, take their own cap, name their remove button, and hold their own input.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	Combobox,
	ComboboxChip,
	ComboboxChips,
	ComboboxChipsInput,
	ComboboxCollection,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxGroup,
	ComboboxInput,
	ComboboxItem,
	ComboboxLabel,
	ComboboxList,
	ComboboxTrigger,
	ComboboxValue,
	type ComboboxSize,
} from "../combobox";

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

const FRUITS: readonly string[] = ["apple", "kale"];

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function shout(value: string): string {
	return value.toUpperCase();
}

function renderFruit(fruit: string): React.JSX.Element {
	return (
		<ComboboxItem key={fruit} value={fruit}>
			{fruit}
		</ComboboxItem>
	);
}

describe("combobox parts", () => {
	it("shows the value through a formatter or through custom children", (): void => {
		render(
			<Combobox<string> items={FRUITS} defaultValue="apple">
				<ComboboxTrigger ariaLabel="Fruit">
					<ComboboxValue formatValue={shout} placeholder="Pick one" />
				</ComboboxTrigger>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByRole("combobox", { name: "Fruit" }).textContent).toContain("APPLE");
		cleanup();

		render(
			<Combobox<string> items={FRUITS} defaultValue="apple">
				<ComboboxTrigger ariaLabel="Fruit">
					<ComboboxValue>Custom</ComboboxValue>
				</ComboboxTrigger>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByRole("combobox", { name: "Fruit" }).textContent).toContain("Custom");
	});

	it("marks an invalid input, renders groups through a collection, and runs the empty action only when it has both parts", (): void => {
		const onAction = vi.fn<() => void>();
		render(
			<Combobox<string> items={FRUITS} open>
				<ComboboxInput aria-label="Fruit" invalid />
				<ComboboxContent>
					<ComboboxList>
						<ComboboxGroup items={FRUITS}>
							<ComboboxLabel>Produce</ComboboxLabel>
							<ComboboxCollection>{renderFruit}</ComboboxCollection>
						</ComboboxGroup>
					</ComboboxList>
				</ComboboxContent>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByRole("combobox", { name: "Fruit" }).getAttribute("aria-invalid")).toBe("true");
		expect(screen.getByText("Produce")).toBeTruthy();
		expect(screen.getByRole("option", { name: "kale" })).toBeTruthy();
		cleanup();

		render(
			<Combobox<string> items={FRUITS} open>
				<ComboboxInput aria-label="Fruit" />
				<ComboboxContent>
					<ComboboxEmpty text="Nothing" actionLabel="Add one" onAction={onAction} />
					<ComboboxEmpty text="Bare" actionLabel="No handler" />
					<ComboboxList>
						<ComboboxCollection>{renderFruit}</ComboboxCollection>
					</ComboboxList>
				</ComboboxContent>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			fireEvent.change(screen.getByRole("combobox", { name: "Fruit" }), { target: { value: "zzz" } });
		});
		expect(screen.getByText("Bare")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "No handler" })).toBeNull();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Add one" }));
		});
		expect(onAction).toHaveBeenCalledTimes(1);
	});

	it.each<readonly [ComboboxSize, string]>([
		["sm", "min-h-8"],
		["lg", "min-h-10"],
	])("sizes the chips row %s, caps the chips (never the input) by its own prop, and names chip removes", (size, height): void => {
		const ref = React.createRef<HTMLInputElement>();
		render(
			<Combobox<string, true> items={FRUITS} multiple defaultValue={["apple", "kale"]} size={size} maxChips={5}>
				<ComboboxChips maxChips={1} overflowLabel="More">
					<ComboboxChip removeLabel="Drop apple">apple</ComboboxChip>
					<ComboboxChip>
						<b>kale</b>
					</ComboboxChip>
					<ComboboxChipsInput ref={ref} aria-label="Add fruit" />
				</ComboboxChips>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);
		const row = document.querySelector("[data-slot=combobox-chips]");
		expect(row?.className).toContain(height);
		expect(screen.getByRole("button", { name: "Drop apple" })).toBeTruthy();
		expect(screen.queryByText("kale")).toBeNull();
		// Regression: the cap once sliced every child, so the trailing search input vanished and counted as a chip.
		expect(ref.current).toBe(screen.getByRole("combobox", { name: "Add fruit" }));
		expect(screen.getByLabelText("More").textContent).toBe("+1");
	});
});
