// @vitest-environment jsdom
// The paging row a level with more to load ends in. In a tree it sits indented under its branch; pressed, it loads
// the next page, and after a failed page it offers a retry that asks again. In columns, a trail column keeps its own
// paging row as a button, and pressing it pages that column without losing the columns to its right.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { PRODUCE, type Produce, ProducePicker, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { CascaderColumns } from "../cascader-columns";
import type { CascaderLoadResult, CascaderNode } from "../cascader-types";

type Item = CascaderNode<Produce>;
type Loader = (node: Item | null, context: { readonly cursor?: string | undefined }) => Promise<CascaderLoadResult<Produce>>;

const ROOTS: readonly Item[] = [{ value: "fruit", label: "Fruit", hasChildren: true }];

const FIRST_PAGE: CascaderLoadResult<Produce> = {
	items: [
		{ value: "apple", label: "Apple", hasChildren: true },
		{ value: "pear", label: "Pear" },
	],
	nextCursor: "page-2",
};

const SECOND_PAGE: CascaderLoadResult<Produce> = { items: [{ value: "plum", label: "Plum" }] };

const APPLE_CHILDREN: CascaderLoadResult<Produce> = { items: [{ value: "gala", label: "Gala" }] };

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function moreRow(): HTMLElement {
	const row = document.querySelector<HTMLElement>('[data-slot="cascader-item"][data-more]');
	if (row === null) {
		throw new Error("no paging row");
	}
	return row;
}

function press(element: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(element, { pointerType: "mouse" });
		fireEvent.mouseUp(element);
		fireEvent.click(element);
	});
}

describe("the paging row in a tree", () => {
	it("loads the next page, then retries a failed one", async (): Promise<void> => {
		let failNext = true;
		const getChildren = vi.fn<Loader>((node, { cursor }) => {
			if (node?.value === "fruit" && cursor === undefined) {
				return Promise.resolve(FIRST_PAGE);
			}
			if (failNext) {
				failNext = false;
				return Promise.reject(new Error("page down"));
			}
			return Promise.resolve(SECOND_PAGE);
		});
		render(<ProducePicker items={ROOTS} mode="tree" getChildren={getChildren} defaultExpanded={["fruit"]} defaultOpen />, { wrapper: UiKitTestProviders });

		await screen.findByRole("treeitem", { name: /Pear/u });
		expect(moreRow().getAttribute("role")).toBe("treeitem");

		press(moreRow());
		await waitFor((): void => {
			expect(moreRow().getAttribute("data-state")).toBe("error");
		});
		expect(moreRow().textContent).toContain("Retry");

		press(moreRow());
		await screen.findByRole("treeitem", { name: /Plum/u });
	});
});

describe("trail column rows", () => {
	it("say their selection state, commit a leaf, and drill a branch from its own depth", (): void => {
		const onValueChange = vi.fn();
		const onPathChange = vi.fn();
		render(
			<ProducePicker
				items={PRODUCE}
				mode="columns"
				multiple
				cascade
				defaultValue={["carrot"]}
				defaultPath={["veg", "leafy"]}
				defaultOpen
				onValueChange={onValueChange}
				onPathChange={onPathChange}
				panelChildren={<CascaderColumns />}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		const carrot = screen.getByRole("button", { name: /Carrot/u });
		expect(carrot.textContent).toContain("selected");
		expect(screen.getByRole("button", { name: /Vegetables/u }).textContent).toContain("partially selected");
		expect(carrot.querySelector('[data-slot="cascader-item-indicator"]')).not.toBeNull();

		act((): void => {
			fireEvent.click(carrot);
		});
		expect(onValueChange).toHaveBeenLastCalledWith([], expect.objectContaining({ reason: "deselect" }));

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /Fruit/u }));
		});
		expect(onPathChange).toHaveBeenLastCalledWith(["fruit"], expect.anything());
	});
});

describe("the paging row in a trail column", () => {
	it("pages the trail column from its button, keeping the columns to its right", async (): Promise<void> => {
		const getChildren = vi.fn<Loader>((node, { cursor }) => {
			if (node?.value === "apple") {
				return Promise.resolve(APPLE_CHILDREN);
			}
			return Promise.resolve(cursor === undefined ? FIRST_PAGE : SECOND_PAGE);
		});
		render(<ProducePicker items={ROOTS} mode="columns" getChildren={getChildren} defaultPath={["fruit", "apple"]} defaultOpen panelChildren={<CascaderColumns />} />, {
			wrapper: UiKitTestProviders,
		});

		await screen.findByRole("option", { name: /Gala/u });
		const trailMore = moreRow();
		expect(trailMore.tagName).toBe("BUTTON");

		act((): void => {
			fireEvent.click(trailMore);
		});
		await screen.findByRole("button", { name: /Plum/u });
		expect(screen.getByRole("option", { name: /Gala/u })).toBeTruthy();
	});
});
