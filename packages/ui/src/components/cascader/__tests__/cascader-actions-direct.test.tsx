// @vitest-environment jsdom
// The root's actions, called the way a custom part calls them. `setSelection` names its reason from what changed
// (an addition selects, a removal deselects, a reorder is a select, `clear` clears, the same values report nothing).
// `navigate` and `navigateAt` keep a disabled subtree shut, toggle a tree branch, wait for a lazy branch's children
// before moving (then move: expand, drill at a depth, or follow a search hit's trail), and a search hit that IS the
// level on screen only resets the highlight. `commit` refuses a disabled select, toggles in multiple mode, and
// announces instead of passing `max`.
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { PRODUCE, type Produce, ProducePicker, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { type CascaderActionsContextValue, type CascaderStateContextValue, useCascaderActions, useCascaderState } from "../cascader-context";
import type { CascaderChangeDetails, CascaderNode, CascaderNodeBase } from "../cascader-types";

type OnValues = (values: readonly string[], details: CascaderChangeDetails<Produce>) => void;
type Item = CascaderNode<Produce>;
type CascaderContextValue = CascaderActionsContextValue & CascaderStateContextValue;

/** The details of the latest `onValueChange` call. */
function lastDetails(onValueChange: ReturnType<typeof vi.fn<OnValues>>): CascaderChangeDetails<Produce> | undefined {
	const call = onValueChange.mock.lastCall;
	if (call === undefined) {
		return undefined;
	}
	const [, details] = call;
	return details;
}

const LAZY: readonly Item[] = [
	{ value: "fruit", label: "Fruit", hasChildren: true },
	{ value: "veg", label: "Vegetables", children: [{ value: "carrot", label: "Carrot" }] },
];

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

/** Hands the root's context to the test. */
function Probe({ onContext }: { readonly onContext: (context: CascaderContextValue) => void }): null {
	const actions = useCascaderActions();
	const state = useCascaderState();
	React.useEffect((): void => {
		onContext({ ...actions, ...state });
	});
	return null;
}

/** Renders the picker with a probe in its panel and returns a reader of the latest context. */
function renderWithProbe(props: React.ComponentProps<typeof ProducePicker>): () => CascaderContextValue {
	let latest: CascaderContextValue | null = null;
	function keep(context: CascaderContextValue): void {
		latest = context;
	}
	render(<ProducePicker defaultOpen {...props} panelChildren={<Probe onContext={keep} />} />, { wrapper: UiKitTestProviders });
	return (): CascaderContextValue => {
		if (latest === null) {
			throw new Error("The probe never rendered");
		}
		return latest;
	};
}

function node(read: () => CascaderContextValue, value: string): CascaderNodeBase {
	return read().resolveNode(value);
}

describe("setSelection", () => {
	it("names the reason from what changed", (): void => {
		const onValueChange = vi.fn<OnValues>();
		const read = renderWithProbe({ items: PRODUCE, multiple: true, onValueChange });

		act((): void => {
			read().setSelection(["apple", "pear"]);
		});
		expect(lastDetails(onValueChange)?.reason).toBe("select");
		act((): void => {
			read().setSelection(["pear", "apple"]);
		});
		expect(lastDetails(onValueChange)?.reason).toBe("select");
		expect(lastDetails(onValueChange)?.node).toBeNull();
		act((): void => {
			read().setSelection(["apple"]);
		});
		expect(lastDetails(onValueChange)?.reason).toBe("deselect");
		const calls = onValueChange.mock.calls.length;
		act((): void => {
			read().setSelection(["apple"]);
		});
		expect(onValueChange.mock.calls.length).toBe(calls);
		act((): void => {
			read().setSelection([], "clear");
		});
		expect(lastDetails(onValueChange)?.reason).toBe("clear");
	});
});

describe("navigate and navigateAt", () => {
	it("keeps a disabled subtree shut, drills at a depth, and toggles a tree branch", (): void => {
		const onPathChange = vi.fn<(path: readonly string[]) => void>();
		const read = renderWithProbe({ items: PRODUCE, onPathChange });

		act((): void => {
			read().navigate(node(read, "herbs"));
			read().navigateAt(node(read, "herbs"), 0);
		});
		expect(onPathChange).not.toHaveBeenCalled();

		act((): void => {
			read().navigateAt(node(read, "veg"), 0);
		});
		expect(read().path).toEqual(["veg"]);
		act((): void => {
			read().navigateAt(node(read, "leafy"), 1);
		});
		expect(read().path).toEqual(["veg", "leafy"]);
	});

	it("toggles a tree branch through navigateAt", (): void => {
		const onExpandedChange = vi.fn<(expanded: readonly string[]) => void>();
		const read = renderWithProbe({ items: PRODUCE, mode: "tree", onExpandedChange });
		act((): void => {
			read().navigateAt(node(read, "fruit"), 0);
		});
		expect(onExpandedChange).toHaveBeenLastCalledWith(["fruit"]);
	});

	it("waits for a lazy branch's children before expanding or drilling at a depth", async (): Promise<void> => {
		const getChildren = vi.fn((): Promise<readonly Item[]> => Promise.resolve([{ value: "apple", label: "Apple" }]));
		const onExpandedChange = vi.fn<(expanded: readonly string[]) => void>();
		const tree = renderWithProbe({ items: LAZY, mode: "tree", getChildren, onExpandedChange });
		act((): void => {
			tree().navigate(node(tree, "fruit"));
		});
		await waitFor((): void => {
			expect(onExpandedChange).toHaveBeenLastCalledWith(["fruit"]);
		});
		cleanup();

		const columns = renderWithProbe({ items: LAZY, mode: "columns", getChildren });
		act((): void => {
			columns().navigateAt(node(columns, "fruit"), 0);
		});
		await waitFor((): void => {
			expect(columns().path).toEqual(["fruit"]);
		});
	});

	it("follows a search hit's trail, waiting for a lazy hit, and only resets the highlight for the level on screen", async (): Promise<void> => {
		const getChildren = vi.fn((): Promise<readonly Item[]> => Promise.resolve([{ value: "apple", label: "Apple" }]));
		const read = renderWithProbe({ items: LAZY, getChildren, searchScope: "global" });

		act((): void => {
			read().setQuery("Veg");
		});
		act((): void => {
			read().navigate(node(read, "fruit"));
		});
		await waitFor((): void => {
			expect(read().path).toEqual(["fruit"]);
		});

		act((): void => {
			read().setQuery("Fru");
		});
		act((): void => {
			read().navigate(node(read, "fruit"));
		});
		expect(read().path).toEqual(["fruit"]);
		expect(read().query).toBe("");
	});
});

describe("commit", () => {
	it("refuses a disabled select, toggles in multiple mode, and announces instead of passing max", (): void => {
		const onValueChange = vi.fn<OnValues>();
		const read = renderWithProbe({ items: PRODUCE, multiple: true, max: 1, onValueChange });

		act((): void => {
			read().commit(node(read, "basil"));
		});
		expect(onValueChange).not.toHaveBeenCalled();

		act((): void => {
			read().commit(node(read, "apple"));
		});
		expect(onValueChange).toHaveBeenLastCalledWith(["apple"], expect.objectContaining({ reason: "select" }));
		act((): void => {
			read().commit(node(read, "pear"));
		});
		expect(onValueChange).toHaveBeenCalledTimes(1);
		expect(screen.getByRole("status").textContent).toMatch(/limit/iu);

		act((): void => {
			read().commit(node(read, "apple"));
		});
		expect(onValueChange).toHaveBeenLastCalledWith([], expect.objectContaining({ reason: "deselect" }));
	});
});
