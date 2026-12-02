// @vitest-environment jsdom
// The navigation parts at their edges. A long drill path collapses its breadcrumb middle into an ellipsis that names
// what it hides; a non-interactive breadcrumb draws every crumb as text; the field keeps the caller's description next
// to its hint and can drop its back control. In a tree, the level keys do nothing with no row highlighted, and Right on
// an open branch with no child rows stays put; in a drill list, Right on a leaf stays put.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { openPicker, PRODUCE, type Produce, ProducePicker, pressKey, searchField, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { Cascader, CascaderContent, CascaderList, CascaderPanel, CascaderTrigger } from "../cascader";
import { CascaderItems } from "../cascader-item";
import { CascaderBreadcrumb, CascaderInput, CascaderNav, CascaderValue } from "../cascader-nav";
import type { CascaderNode } from "../cascader-types";

type Item = CascaderNode<Produce>;

/** A > B > C > D, deep enough for a collapsed middle. */
const DEEP: readonly Item[] = [
	{ value: "a", label: "A", children: [{ value: "b", label: "B", children: [{ value: "c", label: "C", children: [{ value: "d", label: "D" }] }] }] },
];

/** An open branch with nothing under it, then a sibling. */
const HOLLOW: readonly Item[] = [
	{ value: "hollow", label: "Hollow", hasChildren: true, children: [] },
	{ value: "solid", label: "Solid" },
];

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function highlightedName(): string {
	const id = searchField().getAttribute("aria-activedescendant");
	const row = id === null ? null : document.getElementById(id);
	return row?.querySelector("span.truncate")?.textContent ?? "";
}

function DeepPicker({ interactive, describedBy }: { readonly interactive: boolean; readonly describedBy?: string }): React.JSX.Element {
	return (
		<Cascader items={DEEP} defaultPath={["a", "b", "c"]} defaultOpen revealSelected={false}>
			<CascaderTrigger aria-label="Produce">
				<CascaderValue />
			</CascaderTrigger>
			<CascaderContent>
				<CascaderPanel>
					<CascaderNav>
						<CascaderInput showBack={false} aria-describedby={describedBy} />
					</CascaderNav>
					<CascaderBreadcrumb maxSegments={2} interactive={interactive} />
					<CascaderList>
						<CascaderItems />
					</CascaderList>
				</CascaderPanel>
			</CascaderContent>
		</Cascader>
	);
}

describe("the breadcrumb and the field", (): void => {
	it("collapses a long path's middle into an ellipsis naming what it hides, with every crumb as text when not interactive", (): void => {
		render(<DeepPicker interactive={false} describedBy="own-note" />, { wrapper: UiKitTestProviders });

		const ellipsis = document.querySelector('[data-slot="cascader-breadcrumb-ellipsis"]');
		expect(ellipsis?.getAttribute("title")).toContain("B");
		const crumbs = Array.from(document.querySelectorAll('[data-slot="cascader-breadcrumb-item"]'));
		expect(crumbs.map((crumb: Element): string | null => crumb.getAttribute("aria-current"))).toEqual([null, "page"]);

		expect(searchField().getAttribute("aria-describedby")).toMatch(/^own-note \S+-hint$/u);
		expect(document.querySelector('[data-slot="cascader-back"]')).toBeNull();
	});
});

describe("level keys with nowhere to go", (): void => {
	it("does nothing in a tree with no row highlighted", (): void => {
		const onExpandedChange = vi.fn<(expanded: readonly string[]) => void>();
		render(<ProducePicker items={PRODUCE} mode="tree" onExpandedChange={onExpandedChange} />, { wrapper: UiKitTestProviders });
		openPicker();

		pressKey("ArrowRight");
		pressKey("ArrowLeft");

		expect(onExpandedChange).not.toHaveBeenCalled();
	});

	it("stays on an open branch with no child rows", (): void => {
		render(<ProducePicker items={HOLLOW} mode="tree" defaultExpanded={["hollow"]} />, { wrapper: UiKitTestProviders });
		openPicker();
		pressKey("ArrowDown");
		expect(highlightedName()).toBe("Hollow");

		pressKey("ArrowRight");

		expect(highlightedName()).toBe("Hollow");
	});

	it("steps from a disabled child to its open disabled parent, then closes it", (): void => {
		const onExpandedChange = vi.fn<(expanded: readonly string[]) => void>();
		render(<ProducePicker items={PRODUCE} mode="tree" defaultExpanded={["herbs"]} onExpandedChange={onExpandedChange} />, { wrapper: UiKitTestProviders });
		openPicker();
		for (const name of ["Fruit", "Vegetables", "Herbs", "Basil"]) {
			pressKey("ArrowDown");
			expect(highlightedName()).toBe(name);
		}

		pressKey("ArrowLeft");
		expect(highlightedName()).toBe("Herbs");
		pressKey("ArrowLeft");
		expect(onExpandedChange).toHaveBeenLastCalledWith([]);
	});

	it("steps up two levels to a grandparent's child and back to the branch above", (): void => {
		render(<ProducePicker items={PRODUCE} mode="tree" defaultExpanded={["veg", "leafy"]} />, { wrapper: UiKitTestProviders });
		openPicker();
		for (let step = 0; step < 4; step += 1) {
			pressKey("ArrowDown");
		}
		expect(highlightedName()).toBe("Leafy");
		pressKey("ArrowDown");
		expect(highlightedName()).toBe("Kale");

		pressKey("ArrowLeft");
		expect(highlightedName()).toBe("Leafy");
		// Leafy is open: Left closes it first, then the next Left steps past Carrot to Vegetables.
		pressKey("ArrowLeft");
		pressKey("ArrowLeft");
		expect(highlightedName()).toBe("Vegetables");
	});

	it("stays on a leaf in a drill list", (): void => {
		render(<ProducePicker items={PRODUCE} defaultPath={["fruit"]} revealSelected={false} />, { wrapper: UiKitTestProviders });
		openPicker();
		pressKey("ArrowDown");

		act((): void => {
			fireEvent.keyDown(searchField(), { key: "ArrowRight" });
		});

		expect(screen.getByRole("option", { name: /Apple/u })).toBeDefined();
	});
});
