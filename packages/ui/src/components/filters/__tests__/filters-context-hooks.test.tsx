// @vitest-environment jsdom
// The focus and row-state hooks a custom chip reads. Each follows its store: a chip's touched flag, the whole focus,
// the segment that should open itself (only for an auto-open on THIS chip), the segment holding the tab stop. On the
// server every hook answers its resting value. The row-state store ignores a repeat mark, an unknown resolve and an
// empty reset.
import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	createFilterFocusStore,
	createFilterRowStateStore,
	FilterFocusContext,
	FilterRowStateProvider,
	useFilterChipAutoOpen,
	useFilterChipFocused,
	useFilterFocus,
	useFilterFocusEmpty,
	useFilterRowPending,
	useFilterSegmentFocus,
	useFilterTouched,
	type FilterFocusStore,
	type FilterRowStateStore,
} from "../filters-context";

afterEach((): void => {
	cleanup();
});

function Probe({ id }: { readonly id: string }): React.JSX.Element {
	const touched = useFilterTouched(id);
	const pending = useFilterRowPending(id);
	const focus = useFilterFocus();
	const autoOpen = useFilterChipAutoOpen(id);
	const segment = useFilterSegmentFocus(id);
	const empty = useFilterFocusEmpty();
	const focused = useFilterChipFocused(id);
	return <output data-testid="probe">{[touched, pending, focus.id ?? "none", autoOpen ?? "none", segment ?? "none", empty, focused].map(String).join("|")}</output>;
}

function renderProbe(focusStore: FilterFocusStore, rowStore: FilterRowStateStore): void {
	render(
		<FilterFocusContext.Provider value={focusStore}>
			<FilterRowStateProvider value={rowStore}>
				<Probe id="r1" />
			</FilterRowStateProvider>
		</FilterFocusContext.Provider>,
	);
}

function probe(): string {
	return screen.getByTestId("probe").textContent;
}

describe("filter focus and row-state hooks", () => {
	it("follow their stores for this chip", (): void => {
		const focusStore = createFilterFocusStore();
		const rowStore = createFilterRowStateStore();
		renderProbe(focusStore, rowStore);
		expect(probe()).toBe("false|false|none|none|none|true|false");

		act((): void => {
			rowStore.mark("r1");
			rowStore.markPending("r1");
			focusStore.set({ id: "r1", segment: "value", autoOpen: true });
		});
		expect(probe()).toBe("true|true|r1|value|value|false|true");

		act((): void => {
			focusStore.set({ id: "r1", segment: "operator", autoOpen: false });
		});
		expect(probe()).toBe("true|true|r1|none|operator|false|true");

		act((): void => {
			focusStore.set({ id: "r2", segment: "field", autoOpen: true });
		});
		expect(probe()).toBe("true|true|r2|none|none|false|false");
	});

	it("answer their resting values on the server", (): void => {
		const html = renderToString(<Probe id="r1" />);
		expect(html).toContain("false|false|none|none|none|true|false");
	});
});

describe("createFilterRowStateStore", () => {
	it("ignores a repeat mark, an unknown resolve or unmark, and an empty reset", (): void => {
		const store = createFilterRowStateStore();
		const listener = vi.fn<() => void>();
		store.subscribe(listener);

		store.reset();
		store.resolvePending("ghost");
		store.unmark("ghost");
		expect(listener).not.toHaveBeenCalled();

		store.markPending("r1");
		store.markPending("r1");
		expect(listener).toHaveBeenCalledTimes(1);

		store.resolvePending("r1");
		expect(store.isPending("r1")).toBe(false);
		store.mark("r2");
		store.reset();
		expect(store.has("r2")).toBe(false);
		expect(listener).toHaveBeenCalledTimes(4);
	});
});
