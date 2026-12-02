// @vitest-environment jsdom
// The root's small hooks. A controlled value set to itself reports nothing, while a change the parent declined is
// reported every time it is asked for; the load-state hook without a level reads the root's.
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { type Produce, ProducePicker, stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { useCascaderLoadState } from "../cascader-async";
import { useControllable } from "../cascader-model";
import type { CascaderLoadResult } from "../cascader-types";

beforeEach((): void => {
	stubCascaderResizeObserver();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("useControllable", (): void => {
	it("reports nothing for a controlled value set to itself, and reports a value the parent declined", (): void => {
		const onChange = vi.fn<(value: string, meta: null) => void>();
		const { result } = renderHook((): readonly [string, (next: string, meta: null) => void] => useControllable<string, null>("a", "z", onChange));
		function set(next: string): void {
			const [, setValue] = result.current;
			setValue(next, null);
		}

		act((): void => {
			set("a");
		});
		expect(onChange).not.toHaveBeenCalled();

		// The parent keeps "a", so asking for "b" again is a fresh request, not a repeat.
		act((): void => {
			set("b");
			set("b");
		});
		expect(onChange).toHaveBeenCalledTimes(2);
	});
});

describe("useCascaderLoadState", (): void => {
	it("reads the root's state without a level", async (): Promise<void> => {
		function RootState(): React.JSX.Element {
			const state = useCascaderLoadState();
			return <span data-testid="root-state">{state === null ? "never" : String(state.loading)}</span>;
		}
		const getChildren = vi.fn<() => Promise<CascaderLoadResult<Produce>>>((): Promise<CascaderLoadResult<Produce>> =>
			Promise.resolve({ items: [{ value: "fruit", label: "Fruit" }] }),
		);
		render(<ProducePicker items={[]} getChildren={getChildren} defaultOpen panelChildren={<RootState />} />, { wrapper: UiKitTestProviders });

		await waitFor((): void => {
			expect(screen.getByTestId("root-state").textContent).toBe("false");
		});
	});
});
