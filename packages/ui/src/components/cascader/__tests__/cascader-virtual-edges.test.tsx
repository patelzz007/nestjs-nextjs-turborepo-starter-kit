// @vitest-environment jsdom
// Windowing at its edges. An engine without logical padding properties falls back to the physical one, and an
// unparsable padding counts as none; StrictMode's second ref attach to the same box keeps the measured box; a list
// written by hand (no ScrollArea) scrolls itself; a forced-windowed level's paging row carries its explicit index.
import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { type Produce, ProducePicker, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { CascaderList } from "../cascader";
import type { CascaderLoadResult, CascaderNode } from "../cascader-types";
import { CascaderVirtualItems } from "../cascader-virtual";

type Item = CascaderNode<Produce>;

/** Rows in the long level. */
const ROW_COUNT = 200;
/** The viewport height jsdom reports, in pixels. */
const VIEWPORT_PX = 320;
/** The physical inline padding the fallback reads, in pixels. */
const PHYSICAL_PAD_PX = 4;

const MANY: readonly Item[] = Array.from({ length: ROW_COUNT }, (_unused: undefined, position: number): Item => ({
	value: `item-${String(position)}`,
	label: `Item ${String(position)}`,
}));

const VIRTUAL_LIST = (
	<CascaderList>
		<CascaderVirtualItems />
	</CascaderList>
);

beforeEach((): void => {
	stubCascaderResizeObserver();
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

function firstRow(): HTMLElement {
	const [row] = screen.getAllByRole("option");
	if (row === undefined) {
		throw new Error("no rows");
	}
	return row;
}

describe("the rows' box", (): void => {
	it("reads the physical padding where logical padding is missing, and an unparsable one as none", (): void => {
		const original = window.getComputedStyle.bind(window);
		vi.spyOn(window, "getComputedStyle").mockImplementation((element: Element): CSSStyleDeclaration => {
			if (element.querySelector(':scope > [data-slot="cascader-virtual-spacer"]') === null) {
				return original(element);
			}
			// What an engine without `padding-inline-start` reports: no logical value, an unset top.
			const styles = document.createElement("div").style;
			styles.paddingLeft = `${String(PHYSICAL_PAD_PX)}px`;
			return styles;
		});
		render(<ProducePicker items={MANY} defaultOpen panelChildren={VIRTUAL_LIST} />, { wrapper: UiKitTestProviders });

		expect(firstRow().style.insetInlineStart).toBe(`${String(PHYSICAL_PAD_PX)}px`);
		expect(firstRow().style.transform).toBe("translateY(0px)");
	});

	it("keeps the measured box through StrictMode's second attach", (): void => {
		render(
			<React.StrictMode>
				<ProducePicker items={MANY} defaultOpen panelChildren={VIRTUAL_LIST} />
			</React.StrictMode>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getAllByRole("option").length).toBeLessThan(ROW_COUNT);
	});

	it("scrolls a hand-written list itself", (): void => {
		render(
			<ProducePicker
				items={MANY}
				defaultOpen
				panelChildren={
					<ComboboxPrimitive.List data-testid="own-list">
						<CascaderVirtualItems />
					</ComboboxPrimitive.List>
				}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		const list = screen.getByTestId("own-list");
		expect(list.closest('[data-slot="scroll-area-viewport"]')).toBeNull();
		expect(screen.getAllByRole("option").length).toBeLessThan(ROW_COUNT);
	});
});

describe("a forced window", (): void => {
	it("gives the paging row its explicit index", async (): Promise<void> => {
		const getChildren = vi.fn<() => Promise<CascaderLoadResult<Produce>>>((): Promise<CascaderLoadResult<Produce>> =>
			Promise.resolve({ items: [{ value: "fruit", label: "Fruit" }], nextCursor: "page-2" }),
		);
		render(<ProducePicker items={[]} getChildren={getChildren} virtualize defaultOpen panelChildren={VIRTUAL_LIST} />, { wrapper: UiKitTestProviders });

		const more = await waitFor((): HTMLElement => {
			const row = document.querySelector<HTMLElement>('[data-slot="cascader-item"][data-more]');
			if (row === null) {
				throw new Error("no paging row yet");
			}
			return row;
		});
		expect(more.getAttribute("data-index")).toBe("1");
	});
});
