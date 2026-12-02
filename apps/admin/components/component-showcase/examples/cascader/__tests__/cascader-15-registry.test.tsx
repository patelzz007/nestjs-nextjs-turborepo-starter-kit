// @vitest-environment jsdom
// The slow release registry: a release's assets arrive eight at a time behind a "Load more" row until all twenty are
// listed, and a fetch still waiting when the picker goes away is stopped rather than left to fire.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Cascader15Example } from "@/components/component-showcase/examples/cascader/cascader-15";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** Longer than the example's 700ms fake latency. */
const SETTLE_MS = 1_000;
/** Well inside the example's 700ms fake latency. */
const IN_FLIGHT_MS = 100;
/** Every asset a release holds, so the last page has none after it. */
const ASSETS_PER_RELEASE = 20;
/** More pages than a release has, so the paging loop always reaches the end. */
const MAX_PAGES = 10;

async function settle(): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(SETTLE_MS);
	});
}

/** Presses a row the way base-ui commits: a pointer press, then the click. */
async function press(row: HTMLElement): Promise<void> {
	act((): void => {
		fireEvent.pointerDown(row, { pointerType: "mouse" });
		fireEvent.click(row);
	});
	await settle();
}

function loadMoreRow(): HTMLElement | undefined {
	return screen.queryAllByRole("option").find((option: HTMLElement): boolean => option.textContent.includes("Load more"));
}

function assetRows(): readonly HTMLElement[] {
	return screen.queryAllByRole("option").filter((option: HTMLElement): boolean => option.textContent.includes(".tar.gz"));
}

describe("Cascader15Example", (): void => {
	installJsdomUiShims();

	beforeEach((): void => {
		vi.useFakeTimers();
	});

	afterEach((): void => {
		cleanup();
		vi.useRealTimers();
	});

	it("pages a release's assets until all of them are listed", async (): Promise<void> => {
		render(<Cascader15Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("combobox", { name: "Release asset" }));
		await settle();
		await press(screen.getByRole("option", { name: /^keenicons/u }));
		const [release] = screen.getAllByRole("option");
		if (release === undefined) {
			throw new Error("the repository lists its releases");
		}
		await press(release);

		for (let page = 0; page < MAX_PAGES; page += 1) {
			const more = loadMoreRow();
			if (more === undefined) {
				break;
			}
			await press(more);
		}

		expect(loadMoreRow()).toBeUndefined();
		expect(assetRows()).toHaveLength(ASSETS_PER_RELEASE);
	});

	it("stops a fetch that is still waiting when the picker goes away", async (): Promise<void> => {
		const clear = vi.spyOn(window, "clearTimeout");
		const { unmount } = render(<Cascader15Example />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("combobox", { name: "Release asset" }));
		// Part of the way through the fetch's latency: the request is in flight, nothing has arrived.
		await act(async (): Promise<void> => {
			await vi.advanceTimersByTimeAsync(IN_FLIGHT_MS);
		});
		expect(screen.queryByRole("option", { name: /^keenicons/u })).toBeNull();
		const cleared = clear.mock.calls.length;

		unmount();

		// The fetch's latency timer is cleared, not left to resolve into a picker that is gone.
		expect(clear.mock.calls.length).toBeGreaterThan(cleared);
	});
});
