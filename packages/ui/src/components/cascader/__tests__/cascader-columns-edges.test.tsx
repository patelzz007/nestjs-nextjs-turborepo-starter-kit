// @vitest-environment jsdom
// Miller columns at their edges: an explicit height cap reaches the CSS variable; a column whose load failed offers a
// retry that asks again and fills the column; a global search names its column after the whole tree, not the parent.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { openPicker, PRODUCE, type Produce, ProducePicker, searchField, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { CascaderColumns } from "../cascader-columns";
import type { CascaderLoadResult, CascaderNode } from "../cascader-types";

type Item = CascaderNode<Produce>;
type Loader = (node: Item | null) => Promise<CascaderLoadResult<Produce>>;

/** The cap the test sets, in pixels. */
const CAP_PX = 300;

const COLUMNS = <CascaderColumns />;

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("CascaderColumns edges", (): void => {
	it("sets the height variable from an explicit cap", (): void => {
		render(<ProducePicker items={PRODUCE} mode="columns" defaultOpen panelChildren={<CascaderColumns maxHeight={CAP_PX} />} />, { wrapper: UiKitTestProviders });

		const columns = document.querySelector<HTMLElement>('[data-slot="cascader-columns"]');
		expect(columns?.style.getPropertyValue("--cascader-max-height")).toBe(`${String(CAP_PX)}px`);
	});

	it("offers a retry in a column whose load failed, and fills the column when it is pressed", async (): Promise<void> => {
		let failNext = true;
		const getChildren = vi.fn<Loader>((): Promise<CascaderLoadResult<Produce>> => {
			if (failNext) {
				failNext = false;
				return Promise.reject(new Error("down"));
			}
			return Promise.resolve({ items: [{ value: "fruit", label: "Fruit" }] });
		});
		render(<ProducePicker items={[]} mode="columns" getChildren={getChildren} defaultOpen panelChildren={COLUMNS} />, { wrapper: UiKitTestProviders });

		const retry = await waitFor((): HTMLElement => {
			const button = document.querySelector<HTMLElement>('[data-slot="cascader-retry"]');
			if (button === null) {
				throw new Error("no retry yet");
			}
			return button;
		});
		expect(document.querySelector('[data-slot="cascader-column-empty"]')?.getAttribute("data-state")).toBe("error");

		act((): void => {
			fireEvent.click(retry);
		});

		await screen.findByRole("option", { name: /Fruit/u });
		expect(getChildren).toHaveBeenCalledTimes(2);
	});

	it("names the active column after the whole tree during a global search", (): void => {
		render(<ProducePicker items={PRODUCE} mode="columns" searchScope="global" defaultPath={["veg"]} revealSelected={false} panelChildren={COLUMNS} />, {
			wrapper: UiKitTestProviders,
		});
		openPicker();

		act((): void => {
			fireEvent.change(searchField(), { target: { value: "kale" } });
		});

		const active = document.querySelector('[data-slot="cascader-column"][data-active]');
		expect(active?.getAttribute("aria-label")).toBe("Top level");
	});
});
