// @vitest-environment jsdom
// The root at its edges. The deprecated `useCascader` still hands over both halves; `setPath`, `getIndex`, `getState`
// and a `popLevel` at the root work as a custom part calls them; clearing a single selection reports an empty value.
// A row committed by Base UI's drag-select (a release over the highlighted row, no click) goes through the root's
// safety net: a branch that is not selectable drills in, a leaf commits (and stays open with `closeOnSelect` off),
// and in multiple mode a branch drills, a leaf joins, `max` refuses one more, and cascading toggles the row pressed.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { openPicker, optionNames, PRODUCE, type Produce, ProducePicker, pressKey, pressRow, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { type CascaderContextValue, CascaderList } from "../cascader";
import { useCascaderLoadState } from "../cascader-async";
import { CascaderItems } from "../cascader-item";
import { nodeListOf, useMergedCascaderContext } from "../cascader-model";
import type { CascaderChangeDetails } from "../cascader-types";

type OnValue = (value: string, details: CascaderChangeDetails<Produce>) => void;
type OnValues = (values: readonly string[], details: CascaderChangeDetails<Produce>) => void;

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** Hands the root's whole context (the body of the deprecated `useCascader`) to the test. */
function Probe({ onContext }: { readonly onContext: (context: CascaderContextValue) => void }): null {
	const context = useMergedCascaderContext();
	React.useEffect((): void => {
		onContext(context);
	});
	return null;
}

function renderWithProbe(props: React.ComponentProps<typeof ProducePicker>): () => CascaderContextValue {
	let latest: CascaderContextValue | null = null;
	function keep(context: CascaderContextValue): void {
		latest = context;
	}
	render(
		<ProducePicker
			defaultOpen
			{...props}
			panelChildren={
				<>
					<Probe onContext={keep} />
					<CascaderList>
						<CascaderItems />
					</CascaderList>
				</>
			}
		/>,
		{ wrapper: UiKitTestProviders },
	);
	return (): CascaderContextValue => {
		if (latest === null) {
			throw new Error("The probe never rendered");
		}
		return latest;
	};
}

/** Highlights the `steps`-th row with the arrow keys, then releases the pointer over it without a click. */
function dragSelect(name: RegExp, steps: number): void {
	for (let step = 0; step < steps; step += 1) {
		pressKey("ArrowDown");
	}
	act((): void => {
		fireEvent.mouseUp(screen.getByRole("option", { name }), { button: 0 });
	});
}

describe("the root's direct API", (): void => {
	it("hands both halves through the deprecated hook, and moves the path from outside", (): void => {
		const read = renderWithProbe({ items: PRODUCE });

		expect(read().getIndex().byValue.has("fruit")).toBe(true);
		expect(read().getState().path).toEqual([]);

		act((): void => {
			read().popLevel();
		});
		expect(read().path).toEqual([]);

		act((): void => {
			read().setPath(["veg"]);
		});
		expect(read().path).toEqual(["veg"]);
		expect(optionNames()).toContain("Carrot");
	});

	it("invalidates a level through the actions, and reports nothing for a controlled selection set to itself", (): void => {
		const onValueChange = vi.fn<OnValues>();
		const read = renderWithProbe({ items: PRODUCE, multiple: true, value: ["apple"], onValueChange });

		act((): void => {
			read().invalidateLevel(null);
			read().setSelection(read().selectedValues);
		});

		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("has no load state for a level never asked for", (): void => {
		function LoadStateProbe(): React.JSX.Element {
			const state = useCascaderLoadState("fruit");
			return <span data-testid="load-state">{state === null ? "never" : "asked"}</span>;
		}
		render(<ProducePicker defaultOpen items={PRODUCE} panelChildren={<LoadStateProbe />} />, { wrapper: UiKitTestProviders });

		expect(screen.getByTestId("load-state").textContent).toBe("never");
	});

	it("reports an empty value when a single selection is cleared", (): void => {
		const onValueChange = vi.fn<OnValue>();
		const read = renderWithProbe({ items: PRODUCE, defaultValue: "apple", onValueChange });

		act((): void => {
			read().setSelection([]);
		});

		expect(onValueChange).toHaveBeenLastCalledWith("", expect.anything());
	});
});

describe("Base UI's drag-select release", (): void => {
	it("drills into a branch instead of committing it, and commits a leaf without closing", (): void => {
		const onValueChange = vi.fn<OnValue>();
		render(<ProducePicker items={PRODUCE} closeOnSelect={false} onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });
		openPicker();

		dragSelect(/Fruit/u, 1);
		expect(onValueChange).not.toHaveBeenCalled();

		pressRow(/Fruit/u);
		dragSelect(/Apple/u, 1);
		expect(onValueChange).toHaveBeenCalledWith("apple", expect.objectContaining({ reason: "select" }));
		expect(screen.getByRole("option", { name: /Pear/u })).toBeDefined();
	});

	it("adds a leaf, and refuses one past max when several may be chosen", (): void => {
		const onValueChange = vi.fn<OnValues>();
		render(<ProducePicker items={PRODUCE} multiple max={1} defaultPath={["fruit"]} revealSelected={false} onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });
		openPicker();

		pressRow(/Apple/u);
		expect(onValueChange).toHaveBeenLastCalledWith(["apple"], expect.objectContaining({ reason: "select" }));

		onValueChange.mockClear();
		pressRow(/Pear/u);
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("toggles the pressed row under cascading, on and off", (): void => {
		const onValueChange = vi.fn<OnValues>();
		render(<ProducePicker items={PRODUCE} multiple cascade defaultPath={["fruit"]} revealSelected={false} onValueChange={onValueChange} />, {
			wrapper: UiKitTestProviders,
		});
		openPicker();

		pressRow(/Apple/u);
		expect(onValueChange).toHaveBeenLastCalledWith(["apple"], expect.anything());

		pressRow(/Apple/u);
		expect(onValueChange).toHaveBeenLastCalledWith([], expect.anything());
	});
});

describe("nodeListOf", (): void => {
	it("reads Base UI's change value as a list", (): void => {
		const [fruit] = PRODUCE;
		if (fruit === undefined) {
			throw new Error("no fixture");
		}
		expect(nodeListOf([fruit])).toEqual([fruit]);
		expect(nodeListOf(fruit)).toEqual([fruit]);
		expect(nodeListOf(null)).toEqual([]);
	});
});
