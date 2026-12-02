// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { CascaderList } from "../cascader";
import { CascaderColumns } from "../cascader-columns";
import type { CascaderColumn } from "../cascader-context";
import { openPicker, pressKey, pressRow, type Produce, ProducePicker, searchField, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import type { CascaderNode } from "../cascader-types";
import { CascaderVirtualColumn, CascaderVirtualItems } from "../cascader-virtual";

/** Rows in the long level: far more than one viewport holds. */
const ROW_COUNT = 500;
/** The viewport height jsdom reports, in pixels. */
const VIEWPORT_PX = 320;

const MANY: readonly CascaderNode<Produce>[] = Array.from({ length: ROW_COUNT }, (_unused: undefined, position: number): CascaderNode<Produce> => ({
	value: `item-${String(position)}`,
	label: `Item ${String(position)}`,
}));

/** One branch holding the long level, for the tree. */
const GROUPED: readonly CascaderNode<Produce>[] = [{ value: "group", label: "Group", children: MANY }];

/** Children under the first column's branch. */
const DEEP_CHILDREN = 3;

const DEEP: CascaderNode<Produce> = {
	value: "deep",
	label: "Deep",
	children: Array.from({ length: DEEP_CHILDREN }, (_unused: undefined, position: number): CascaderNode<Produce> => ({
		value: `deep-${String(position)}`,
		label: `Deep child ${String(position)}`,
	})),
};

/** A branch first, then the long level: opening it leaves a long trail column. */
const DEEP_FIRST: readonly CascaderNode<Produce>[] = [DEEP, ...MANY];

/** The same branch in a short level. */
const SHORT_FIRST: readonly CascaderNode<Produce>[] = [DEEP, ...MANY.slice(0, 2)];

beforeEach((): void => {
	stubCascaderResizeObserver();
	// jsdom lays nothing out: give every element the viewport's size, so the virtualizer has a window to
	// fill. It reads the scroll element's client size (the viewport) and each row's offset size.
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VIEWPORT_PX);
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(VIEWPORT_PX);
	vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(VIEWPORT_PX);
	vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(VIEWPORT_PX);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const VIRTUAL_LIST = (
	<CascaderList>
		<CascaderVirtualItems />
	</CascaderList>
);

function renderVirtualColumn(column: CascaderColumn): React.ReactNode {
	return <CascaderVirtualColumn column={column} />;
}

const VIRTUAL_COLUMNS = <CascaderColumns>{renderVirtualColumn}</CascaderColumns>;

describe("CascaderVirtualItems", (): void => {
	it("windows a long level: a fraction of the rows mount, each with its explicit position", (): void => {
		render(<ProducePicker items={MANY} defaultOpen panelChildren={VIRTUAL_LIST} />, { wrapper: UiKitTestProviders });
		const rows = screen.getAllByRole("option");
		expect(rows.length).toBeGreaterThan(0);
		expect(rows.length).toBeLessThan(ROW_COUNT);
		expect(screen.getByRole("listbox").getAttribute("data-virtualized")).toBe("");
		const [first] = rows;
		expect(first?.getAttribute("aria-setsize")).toBe(String(ROW_COUNT));
		expect(first?.getAttribute("data-index")).toBe("0");
		expect(document.querySelector('[data-slot="cascader-virtual-spacer"]')).toBeTruthy();
	});

	it("renders every row below the threshold", (): void => {
		render(<ProducePicker items={MANY.slice(0, 5)} defaultOpen panelChildren={VIRTUAL_LIST} />, { wrapper: UiKitTestProviders });
		expect(screen.getAllByRole("option")).toHaveLength(5);
		expect(screen.getByRole("listbox").hasAttribute("data-virtualized")).toBe(false);
	});
});

describe("CascaderVirtualItems, highlighted, searched and as a tree", (): void => {
	it("keeps the highlighted row mounted, and windows the search results", (): void => {
		render(<ProducePicker items={MANY} panelChildren={VIRTUAL_LIST} />, { wrapper: UiKitTestProviders });
		openPicker();
		pressKey("ArrowDown");
		pressKey("ArrowDown");
		const activeId = searchField().getAttribute("aria-activedescendant");
		expect(activeId === null ? null : document.getElementById(activeId)).not.toBeNull();

		act((): void => {
			fireEvent.change(searchField(), { target: { value: "Item 4" } });
		});
		expect(screen.getAllByRole("option").length).toBeGreaterThan(0);
	});

	it("windows a tree's flattened rows, each with its own set size and position", (): void => {
		render(<ProducePicker items={GROUPED} mode="tree" defaultExpanded={["group"]} defaultOpen panelChildren={VIRTUAL_LIST} />, { wrapper: UiKitTestProviders });
		const rows = screen.getAllByRole("treeitem");
		expect(rows.length).toBeGreaterThan(1);
		expect(rows.length).toBeLessThan(ROW_COUNT);
		const [group, child] = rows;
		expect(group?.getAttribute("aria-setsize")).toBe("1");
		expect(child?.getAttribute("aria-setsize")).toBe(String(ROW_COUNT));
		expect(child?.getAttribute("aria-posinset")).toBe("1");
	});
});

describe("CascaderVirtualColumn", (): void => {
	it("windows the active Miller column", (): void => {
		render(<ProducePicker items={MANY} mode="columns" defaultOpen panelChildren={VIRTUAL_COLUMNS} />, { wrapper: UiKitTestProviders });
		const rows = screen.getAllByRole("option");
		expect(rows.length).toBeGreaterThan(0);
		expect(rows.length).toBeLessThan(ROW_COUNT);
	});

	it("windows a long trail column too, its open row pointing at the next column", (): void => {
		render(<ProducePicker items={DEEP_FIRST} mode="columns" defaultOpen panelChildren={VIRTUAL_COLUMNS} />, { wrapper: UiKitTestProviders });
		pressRow(/^Deep/u);

		const opener = screen.getByRole("button", { name: /^Deep/u });
		expect(opener.getAttribute("aria-expanded")).toBe("true");
		expect(opener.getAttribute("aria-controls")).toMatch(/-column-1$/u);
		expect(screen.getAllByRole("option")).toHaveLength(DEEP_CHILDREN);
	});

	it("leaves a short trail column plain unless the root forces windowing", (): void => {
		const { unmount } = render(<ProducePicker items={SHORT_FIRST} mode="columns" defaultOpen panelChildren={VIRTUAL_COLUMNS} />, {
			wrapper: UiKitTestProviders,
		});
		pressRow(/^Deep/u);
		expect(document.querySelectorAll('[data-slot="cascader-virtual-spacer"]')).toHaveLength(0);
		unmount();

		render(<ProducePicker items={SHORT_FIRST} mode="columns" virtualize defaultOpen panelChildren={VIRTUAL_COLUMNS} />, { wrapper: UiKitTestProviders });
		pressRow(/^Deep/u);
		expect(document.querySelectorAll('[data-slot="cascader-virtual-spacer"]')).toHaveLength(2);
	});
});
