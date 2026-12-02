// @vitest-environment jsdom
// The combobox's remaining edges. Chips take the Root's cap when they set none; a chip whose label is not plain text
// gets the generic remove name, and a chip can go without its remove button. The create row hands its query back.
// The parts' context throws outside a Combobox, a chip label that is not text reads as none, and the anchor ref
// starts empty.
import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxCreate, useComboboxAnchor } from "../combobox";
import { extractStringChild, useComboboxContext } from "../combobox-context";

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

const FRUITS: readonly string[] = ["apple", "kale", "pear"];

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function createLabel(query: string): string {
	return `Create "${query}"`;
}

describe("combobox chips", () => {
	it("take the Root's cap, name a non-text chip's remove generically, and leave out a remove button on request", (): void => {
		render(
			<Combobox<string, true> items={FRUITS} multiple defaultValue={["apple", "kale", "pear"]} maxChips={2}>
				<ComboboxChips>
					<ComboboxChip showRemove={false}>apple</ComboboxChip>
					<ComboboxChip>
						<b>kale</b>
					</ComboboxChip>
					<ComboboxChip>pear</ComboboxChip>
					<ComboboxChipsInput aria-label="Add fruit" />
				</ComboboxChips>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByText("apple")).toBeTruthy();
		expect(screen.getByText("kale")).toBeTruthy();
		expect(screen.queryByText("pear")).toBeNull();
		// apple shows no remove button; kale's is named without its label.
		expect(screen.getAllByRole("button", { name: UI_KIT_LABELS_EN.combobox.removeOptionFallback })).toHaveLength(1);
		expect(screen.getByLabelText(UI_KIT_LABELS_EN.combobox.moreSelected).textContent).toBe("+1");
	});
});

describe("ComboboxCreate", () => {
	it("hands the typed query back when chosen", (): void => {
		const onCreate = vi.fn<(query: string) => void>();
		render(<ComboboxCreate query="plum" createLabel={createLabel} onCreate={onCreate} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: 'Create "plum"' }));

		expect(onCreate).toHaveBeenCalledWith("plum");
	});
});

describe("combobox context helpers", () => {
	it("throws for a part outside a Combobox", (): void => {
		expect((): void => {
			renderHook(useComboboxContext);
		}).toThrow("Combobox parts must be rendered inside <Combobox>.");
	});

	it("reads a chip's text label, and none from anything else", (): void => {
		expect(extractStringChild("apple")).toBe("apple");
		expect(extractStringChild(<b>kale</b>)).toBeUndefined();
	});

	it("starts the anchor ref empty", (): void => {
		const { result } = renderHook(useComboboxAnchor);

		expect(result.current.current).toBeNull();
	});
});
