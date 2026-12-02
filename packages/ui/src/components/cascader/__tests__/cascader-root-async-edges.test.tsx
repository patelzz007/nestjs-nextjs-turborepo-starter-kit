// @vitest-environment jsdom
// The root where loads, timers and other popups meet. A query's match count reaches the live region only after the
// debounce; a tree branch whose load comes back empty shows no paging row; a drill held for a load is dropped when the
// caller disables the branch before the answer lands; Escape in the field while a footer flyout is open closes only
// the flyout; a value absent from `items` reports itself as its own path.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import {
	openPicker,
	optionNames,
	PRODUCE,
	type Produce,
	ProducePicker,
	pressRow,
	searchField,
	stubCascaderResizeObserver,
} from "@workspace/ui/testing/cascader-test-fixtures";
import { CascaderList, useCascaderActions } from "../cascader";
import type { CascaderChildrenResult } from "../cascader-async";
import { CascaderFooter } from "../cascader-footer";
import { CascaderItems } from "../cascader-item";
import { CASCADER_ANNOUNCE_DEBOUNCE_MS } from "../cascader-model";
import type { CascaderActionItem, CascaderChangeDetails, CascaderNode } from "../cascader-types";

type Item = CascaderNode<Produce>;
type OnValue = (value: string, details: CascaderChangeDetails<Produce>) => void;

const ROOTS: readonly Item[] = [
	{ value: "fruit", label: "Fruit", hasChildren: true },
	{ value: "nuts", label: "Nuts", hasChildren: true },
];

const FRUIT: readonly Item[] = [{ value: "apple", label: "Apple" }];

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** Lets a load's microtask hand-off run. */
async function flushLoads(): Promise<void> {
	await act(async (): Promise<void> => {
		await Promise.resolve();
	});
}

/** A loader the test settles by hand, one parked answer per call. */
function createManualLoader(): {
	readonly getChildren: (node: Item | null) => Promise<CascaderChildrenResult<Produce>>;
	readonly settle: (result: CascaderChildrenResult<Produce>) => void;
} {
	const pending: ((result: CascaderChildrenResult<Produce>) => void)[] = [];
	return {
		getChildren: (): Promise<CascaderChildrenResult<Produce>> =>
			new Promise((resolve: (result: CascaderChildrenResult<Produce>) => void): void => {
				pending.push(resolve);
			}),
		settle: (result: CascaderChildrenResult<Produce>): void => {
			pending.shift()?.(result);
		},
	};
}

describe("the deferred match count", (): void => {
	it("reaches the live region only once the debounce has passed", (): void => {
		vi.useFakeTimers();
		render(<ProducePicker items={PRODUCE} />, { wrapper: UiKitTestProviders });
		openPicker();

		act((): void => {
			fireEvent.change(searchField(), { target: { value: "fru" } });
		});
		expect(screen.getByRole("status").textContent).not.toMatch(/1 result/u);

		act((): void => {
			vi.advanceTimersByTime(CASCADER_ANNOUNCE_DEBOUNCE_MS);
		});
		expect(screen.getByRole("status").textContent).toMatch(/1/u);
	});
});

describe("loads in a tree and held drills", (): void => {
	it("shows no paging row under a tree branch whose load came back empty", async (): Promise<void> => {
		const loader = createManualLoader();
		render(<ProducePicker items={ROOTS} mode="tree" getChildren={loader.getChildren} defaultOpen />, { wrapper: UiKitTestProviders });

		act((): void => {
			fireEvent.click(screen.getByRole("treeitem", { name: /Fruit/u }));
		});
		await flushLoads();
		await act(async (): Promise<void> => {
			loader.settle([]);
			await Promise.resolve();
		});

		expect(document.querySelector('[data-slot="cascader-item"][data-more]')).toBeNull();
	});

	it("drops a held drill when the caller disables the branch before its load lands", async (): Promise<void> => {
		const loader = createManualLoader();
		const { rerender } = render(<ProducePicker items={ROOTS} getChildren={loader.getChildren} />, { wrapper: UiKitTestProviders });
		openPicker();

		pressRow(/Fruit/u);
		await flushLoads();
		const [fruit, nuts] = ROOTS;
		if (fruit === undefined || nuts === undefined) {
			throw new Error("no fixture");
		}
		rerender(<ProducePicker items={[{ ...fruit, disabled: true }, nuts]} getChildren={loader.getChildren} />);
		await act(async (): Promise<void> => {
			loader.settle(FRUIT);
			await Promise.resolve();
		});

		expect(optionNames()).toEqual(["Fruit", "Nuts"]);
	});
});

describe("Escape with a footer flyout open", (): void => {
	it("closes only the flyout when pressed in the field", (): void => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		const actions: readonly CascaderActionItem[] = [{ value: "import", label: "Import", items: [{ value: "csv", label: "From CSV" }] }];
		render(
			<ProducePicker
				items={PRODUCE}
				actions={actions}
				onOpenChange={onOpenChange}
				panelChildren={
					<>
						<CascaderList>
							<CascaderItems />
						</CascaderList>
						<CascaderFooter />
					</>
				}
			/>,
			{ wrapper: UiKitTestProviders },
		);
		openPicker();
		act((): void => {
			fireEvent.keyDown(screen.getByRole("button", { name: /Import/u }), { key: "ArrowRight" });
		});
		expect(screen.getByRole("menu", { name: /Import/u })).toBeDefined();

		onOpenChange.mockClear();
		act((): void => {
			fireEvent.keyDown(searchField(), { key: "Escape" });
		});

		expect(onOpenChange).not.toHaveBeenCalledWith(false, expect.anything());
	});
});

describe("a value absent from items", (): void => {
	it("reports itself as its own path", (): void => {
		const onValueChange = vi.fn<OnValue>();
		let select: ((values: readonly string[]) => void) | null = null;
		function Probe(): null {
			const { setSelection } = useCascaderActions();
			React.useEffect((): void => {
				select = setSelection;
			});
			return null;
		}
		render(<ProducePicker items={PRODUCE} defaultOpen onValueChange={onValueChange} panelChildren={<Probe />} />, { wrapper: UiKitTestProviders });

		act((): void => {
			select?.(["ghost"]);
		});

		expect(onValueChange).toHaveBeenLastCalledWith("ghost", expect.objectContaining({ path: [{ value: "ghost", label: "ghost" }] }));
	});
});
