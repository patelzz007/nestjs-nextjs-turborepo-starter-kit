// @vitest-environment jsdom
// The headless selection hook and the value helpers. With nothing selected the hook has no first node and an empty
// first path; with the caller's items the nodes come back typed, without them they carry no data; `remove` and
// `clear` edit the selection. A blank single value is no selection, and blanks drop out of a list. A controlled
// cascader that already holds a value reports nothing when that value is chosen again.
import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { openPicker, PRODUCE, type Produce, ProducePicker, pressRow, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { type CascaderSelection, toSingleSelection, useCascaderSelection, withoutBlank } from "../cascader-model";
import type { CascaderChangeDetails, CascaderNode } from "../cascader-types";

type Selection = CascaderSelection<CascaderNode<Produce>>;
type OnValues = (values: readonly string[], details: CascaderChangeDetails<Produce>) => void;

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function Probe({ typed, onSelection }: { readonly typed: boolean; readonly onSelection: (selection: Selection) => void }): null {
	const selection = useCascaderSelection<Produce>(typed ? PRODUCE : undefined);
	React.useEffect((): void => {
		onSelection(selection);
	});
	return null;
}

function renderWithProbe(typed: boolean, props: React.ComponentProps<typeof ProducePicker>): () => Selection {
	let latest: Selection | null = null;
	function keep(selection: Selection): void {
		latest = selection;
	}
	render(<ProducePicker defaultOpen {...props} panelChildren={<Probe typed={typed} onSelection={keep} />} />, { wrapper: UiKitTestProviders });
	return (): Selection => {
		if (latest === null) {
			throw new Error("The probe never rendered");
		}
		return latest;
	};
}

describe("useCascaderSelection", (): void => {
	it("has no first node and an empty first path while nothing is selected", (): void => {
		const read = renderWithProbe(true, { items: PRODUCE, multiple: true });

		expect(read().first).toBeNull();
		expect(read().firstPath).toEqual([]);
		expect(read().isEmpty).toBe(true);
	});

	it("types the nodes from the caller's items, removes one, and clears the rest", (): void => {
		const onValueChange = vi.fn<OnValues>();
		const read = renderWithProbe(true, { items: PRODUCE, multiple: true, defaultValue: ["apple", "pear"], onValueChange });

		expect(read().first?.data).toEqual({ kcal: 52 });
		expect(read().firstPath.map((node: CascaderNode<Produce>): string => node.value)).toEqual(["fruit", "apple"]);

		act((): void => {
			read().remove("apple");
		});
		expect(onValueChange).toHaveBeenLastCalledWith(["pear"], expect.anything());

		act((): void => {
			read().clear();
		});
		expect(onValueChange).toHaveBeenLastCalledWith([], expect.objectContaining({ reason: "clear" }));
	});

	it("gives untyped nodes without the caller's items", (): void => {
		const read = renderWithProbe(false, { items: PRODUCE, multiple: true, defaultValue: ["apple"] });

		expect(read().first?.value).toBe("apple");
		expect(read().first?.data).toBeUndefined();
	});
});

describe("value helpers", (): void => {
	it("reads a blank single value as no selection, and drops blanks from a list", (): void => {
		expect(toSingleSelection("")).toEqual([]);
		expect(toSingleSelection("apple")).toEqual(["apple"]);
		expect(withoutBlank(["", "apple"])).toEqual(["apple"]);
		expect(withoutBlank(["apple"])).toEqual(["apple"]);
	});

	it("reports nothing when a controlled cascader's own value is chosen again", (): void => {
		const onValueChange = vi.fn<(value: string) => void>();
		render(<ProducePicker items={PRODUCE} value="apple" defaultPath={["fruit"]} revealSelected={false} onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });
		openPicker();

		pressRow(/Apple/u);

		expect(onValueChange).not.toHaveBeenCalled();
	});
});
