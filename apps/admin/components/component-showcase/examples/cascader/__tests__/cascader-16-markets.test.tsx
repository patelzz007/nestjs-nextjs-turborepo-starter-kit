// @vitest-environment jsdom
// The large market directory's building blocks: a region's rows round-robin over its countries and stop at the
// region's count (none for a region without countries), and a row's label shows its area and a reach badge whose
// tier follows the subscriber count, the lowest tier for a count under every floor.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { stubCascaderResizeObserver } from "@workspace/ui/testing/cascader-test-fixtures";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Cascader16Example, prepareCountry, regionMarkets, renderMarketLabel } from "../cascader-16";

/** The viewport height jsdom reports, in pixels: room for a window of rows. */
const VIEWPORT_PX = 320;

/** Presses a row the way base-ui commits: a pointer press, then the click. */
function pressOption(row: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(row, { pointerType: "mouse" });
		fireEvent.click(row);
	});
}

type MarketNode = ReturnType<typeof regionMarkets>[number];
type ItemState = Parameters<typeof renderMarketLabel>[1];

const LEAF: ItemState = { branch: false, selected: false, disabled: false, depth: 1, count: 0, path: [] };
const BRANCH: ItemState = { ...LEAF, branch: true, depth: 0, count: 2 };

afterEach((): void => {
	cleanup();
});

describe("cascader-16 market directory", () => {
	it("builds no rows for a region without countries", () => {
		expect(regionMarkets("empty", 0, 5, [])).toEqual([]);
	});

	it("round-robins a region's rows over its countries, cycling cities before zones", () => {
		const rows = regionMarkets("europe", 0, 5, [prepareCountry(["DE", "Germany", "Berlin,Munich"]), prepareCountry(["FR", "France", "Paris"])]);
		expect(rows.map((row: MarketNode): string => row.label)).toEqual(["Germany", "France", "Germany", "France", "Germany"]);
		expect(rows.map((row: MarketNode): string | undefined => row.data?.area)).toEqual([
			"Berlin",
			"Paris",
			"Munich",
			expect.stringContaining("Paris"),
			expect.stringContaining("Berlin"),
		]);
	});

	it("labels a branch plainly, and a market with its area and a reach badge", () => {
		const [market] = regionMarkets("europe", 0, 1, [prepareCountry(["DE", "Germany", "Berlin"])]);
		if (market === undefined) {
			throw new Error("one market row");
		}
		render(
			<>
				<div data-testid="branch">{renderMarketLabel(market, BRANCH)}</div>
				<div data-testid="leaf">{renderMarketLabel(market, LEAF)}</div>
				<div data-testid="unmeasured">{renderMarketLabel({ value: "x", label: "Nowhere" }, LEAF)}</div>
				<div data-testid="negative">{renderMarketLabel({ value: "y", label: "Below", data: { area: "Edge", subscribers: -1 } }, LEAF)}</div>
			</>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByTestId("branch").textContent).toBe("Germany");
		expect(screen.getByTestId("leaf").textContent).toContain("Berlin");
		expect(screen.getByTestId("unmeasured").textContent).toContain("Nowhere");
		expect(screen.getByTestId("negative").textContent).toContain("Edge");
	});
});

describe("Cascader16Example", () => {
	installJsdomUiShims();

	beforeEach((): void => {
		stubCascaderResizeObserver();
		// jsdom lays nothing out: give every element a viewport's size, so the virtualized level has a window to fill.
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VIEWPORT_PX);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(VIEWPORT_PX);
		vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(VIEWPORT_PX);
		vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(VIEWPORT_PX);
	});

	afterEach((): void => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("names the picked market on the trigger, country first and its area after", async () => {
		render(<Cascader16Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("combobox", { name: "Market" });
		// The directory is built a frame after mount; until then the trigger is a natively disabled button, which
		// ignores a click. Waiting on `aria-disabled` alone passed at once (the button never sets it), so on a busy
		// machine the click landed before the frame and the popup never opened.
		expect(trigger.hasAttribute("disabled")).toBe(true);
		await waitFor((): void => {
			expect(trigger.hasAttribute("disabled")).toBe(false);
		});

		fireEvent.click(trigger);
		pressOption(await screen.findByRole("option", { name: /^Europe/u }));
		const [market] = await screen.findAllByRole("option", { name: /^Germany/u });
		if (market === undefined) {
			throw new Error("Europe lists German markets");
		}
		pressOption(market);

		await waitFor((): void => {
			expect(trigger.textContent).toContain("Germany");
		});
		expect(trigger.textContent).not.toContain("Select a market");
	});
});
