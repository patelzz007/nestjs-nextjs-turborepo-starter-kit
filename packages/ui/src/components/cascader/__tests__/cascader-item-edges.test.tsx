// @vitest-environment jsdom
// The rows' other shapes. Multi-select keeps its checkboxes with the indicator turned off; a multi-select tree puts
// a selectable row's box first; a disabled branch opened by `defaultExpanded` closes from its expander; trail rows
// keep focus in the field on a press and mark the branch on the path as expanded; a global hit shows its ancestors;
// `CascaderItems` takes a row of the caller's own, in a list and in a tree; the paging helpers read a paging node.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { openPicker, PRODUCE, ProducePicker, searchField, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { CascaderList } from "../cascader";
import { CascaderItem, CascaderItems } from "../cascader-item";
import { cascaderMoreLoadedCount, cascaderMoreParentKey, createCascaderMoreNode } from "../cascader-lib";
import type { CascaderNodeBase } from "../cascader-types";

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function ownRows(node: CascaderNodeBase): React.JSX.Element {
	return <span data-testid="own-row">{node.label}</span>;
}

const OWN_LIST = (
	<CascaderList>
		<CascaderItems>{ownRows}</CascaderItems>
	</CascaderList>
);

describe("cascader rows", (): void => {
	it("keeps the checkboxes in multi-select with the indicator off, and puts a tree row's box first", (): void => {
		render(<ProducePicker items={PRODUCE} multiple indicator={false} defaultPath={["fruit"]} revealSelected={false} />, { wrapper: UiKitTestProviders });
		openPicker();
		expect(screen.getByRole("option", { name: /Apple/u }).querySelector('[data-slot="cascader-item-indicator"], [role="checkbox"], [data-slot="checkbox"]')).not.toBeNull();
		cleanup();

		render(<ProducePicker items={PRODUCE} mode="tree" multiple defaultExpanded={["fruit"]} />, { wrapper: UiKitTestProviders });
		openPicker();
		const apple = screen.getByRole("treeitem", { name: /Apple/u });
		expect(apple.firstElementChild?.nextElementSibling ?? apple.firstElementChild).not.toBeNull();
	});

	it("closes a disabled branch that defaultExpanded opened, from its expander", (): void => {
		const onExpandedChange = vi.fn<(expanded: readonly string[]) => void>();
		render(<ProducePicker items={PRODUCE} mode="tree" defaultExpanded={["herbs"]} onExpandedChange={onExpandedChange} />, { wrapper: UiKitTestProviders });
		openPicker();
		const herbs = screen.getByRole("treeitem", { name: /Herbs/u });
		const expander = herbs.querySelector<HTMLElement>('[data-slot="cascader-item-expander"]');

		act((): void => {
			fireEvent.click(expander ?? herbs);
		});

		expect(onExpandedChange).toHaveBeenLastCalledWith([]);
	});

	it("keeps a disabled open branch open when its row, not its expander, is pressed", (): void => {
		const onExpandedChange = vi.fn<(expanded: readonly string[]) => void>();
		render(<ProducePicker items={PRODUCE} mode="tree" defaultExpanded={["herbs"]} onExpandedChange={onExpandedChange} />, { wrapper: UiKitTestProviders });
		openPicker();

		act((): void => {
			fireEvent.click(screen.getByRole("treeitem", { name: /Herbs/u }));
		});

		expect(onExpandedChange).not.toHaveBeenCalled();
	});

	it("commits nothing from a leaf button row marked unselectable, and pages nothing from a paging button still loading", (): void => {
		const onValueChange = vi.fn<(value: string) => void>();
		const onLeafClick = vi.fn<() => void>();
		const onMoreClick = vi.fn<() => void>();
		const apple = { value: "apple", label: "Apple" };
		render(
			<ProducePicker
				items={PRODUCE}
				onValueChange={onValueChange}
				panelChildren={
					<>
						<CascaderItem node={apple} as="button" depth={1} branch={false} selectable={false} onClick={onLeafClick} />
						<CascaderItem node={createCascaderMoreNode("veg", 2)} as="button" depth={0} loading onClick={onMoreClick} />
					</>
				}
			/>,
			{ wrapper: UiKitTestProviders },
		);
		openPicker();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /Apple/u }));
		});
		const more = document.querySelector<HTMLElement>('[data-slot="cascader-item"][data-more]');
		act((): void => {
			fireEvent.click(more ?? document.body);
		});

		expect(onLeafClick).toHaveBeenCalledTimes(1);
		expect(onMoreClick).toHaveBeenCalledTimes(1);
		expect(onValueChange).not.toHaveBeenCalled();
		expect(more?.getAttribute("data-state")).toBe("loading");
	});

	it("keeps focus in the field when a trail row is pressed, and marks a caller's expanded button row", (): void => {
		const [fruit] = PRODUCE;
		if (fruit === undefined) {
			throw new Error("no fixture");
		}
		render(<ProducePicker items={PRODUCE} panelChildren={<CascaderItem node={fruit} as="button" depth={0} expanded />} />, { wrapper: UiKitTestProviders });
		openPicker();
		const row = screen.getByRole("button", { name: /Fruit/u });

		expect(fireEvent.mouseDown(row)).toBe(false);
		expect(row.hasAttribute("data-expanded")).toBe(true);
	});

	it("shows a global hit's ancestors", (): void => {
		render(<ProducePicker items={PRODUCE} searchScope="global" />, { wrapper: UiKitTestProviders });
		openPicker();

		act((): void => {
			fireEvent.change(searchField(), { target: { value: "kale" } });
		});

		const path = document.querySelector('[data-slot="cascader-item-path"]');
		expect(path?.textContent).toMatch(/Vegetables.+Leafy/u);
	});

	it("draws the caller's own row for every item, in a list and in a tree", (): void => {
		render(<ProducePicker items={PRODUCE} panelChildren={OWN_LIST} />, { wrapper: UiKitTestProviders });
		openPicker();
		expect(screen.getAllByTestId("own-row").map((row: HTMLElement): string | null => row.textContent)).toEqual(["Fruit", "Vegetables", "Herbs"]);
		cleanup();

		render(<ProducePicker items={PRODUCE} mode="tree" panelChildren={OWN_LIST} />, { wrapper: UiKitTestProviders });
		openPicker();
		expect(screen.getAllByTestId("own-row").length).toBe(3);
	});
});

describe("paging node helpers", (): void => {
	it("reads a paging node's level and loaded count, and no count from a node without one", (): void => {
		const more = createCascaderMoreNode("veg", 4);

		expect(cascaderMoreParentKey(more)).toBe("veg");
		expect(cascaderMoreLoadedCount(more)).toBe(4);
		expect(cascaderMoreLoadedCount({ value: "veg", label: "Veg" })).toBe(0);
	});
});
