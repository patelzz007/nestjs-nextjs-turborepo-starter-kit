// @vitest-environment jsdom
// Every color picker example also has to read right with no colour at all: the overlay paints nothing, the theme
// preview keeps the page's own tokens, the contrast checker has no ratio, the format list and the inspector say so,
// an empty commit leaves the recent list alone, and the toolbar's highlight menu clears back to no highlight.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ColorPicker } from "@workspace/ui/components/color-picker";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { ColorPicker10Example } from "../color-picker-10";
import { InspectorValue } from "../color-picker-12";
import { contrastRatioOf, ratioLabel } from "../color-picker-13";
import { overlayStyleFor } from "../color-picker-4";
import { primaryCssLine, primaryTokensFor } from "../color-picker-6";
import { FormatList } from "../color-picker-7";
import { rememberColor } from "../color-picker-9";

/** The figures the contrast checker shows for its sample pair. */
const SAMPLE_TEXT = "#000000";
const SAMPLE_BACKGROUND = "#ffffff";
const BLACK_ON_WHITE_RATIO = 21;
/** The recent list's cap in the brush example. */
const MAX_RECENT = 8;

afterEach((): void => {
	cleanup();
});

describe("color picker example helpers with and without a colour", (): void => {
	it("paints the banner overlay with the picked colour, or leaves it see-through", (): void => {
		expect(overlayStyleFor("rgb(15 23 42 / 0.55)")).toEqual({ background: "rgb(15 23 42 / 0.55)" });
		expect(overlayStyleFor(null)).toEqual({ background: "transparent" });
	});

	it("re-points both theme tokens for a picked primary, and none while it is empty", (): void => {
		const tokens = primaryTokensFor("#2563eb");
		expect(tokens["--primary"]).toMatch(/^oklch\(/u);
		expect(tokens["--primary-foreground"]).toBeDefined();
		expect(primaryTokensFor(null)).toEqual({});
		expect(primaryCssLine("#2563eb")).toBe("--primary: #2563eb;");
		expect(primaryCssLine(null)).toBe("--primary: none;");
	});

	it("measures the contrast of a full pair, and has no ratio while either side is empty", (): void => {
		expect(contrastRatioOf(SAMPLE_TEXT, SAMPLE_BACKGROUND)).toBe(BLACK_ON_WHITE_RATIO);
		expect(contrastRatioOf(null, SAMPLE_BACKGROUND)).toBeNull();
		expect(contrastRatioOf(SAMPLE_TEXT, null)).toBeNull();
		expect(ratioLabel(BLACK_ON_WHITE_RATIO)).toBe("21.00:1");
		expect(ratioLabel(null)).toBe("None");
	});

	it("moves a committed colour to the front once, keeps the cap, and ignores an empty commit", (): void => {
		const recent = ["#111111", "#222222"];
		expect(rememberColor(recent, "#222222")).toEqual(["#222222", "#111111"]);
		expect(rememberColor(recent, null)).toBe(recent);
		expect(rememberColor(recent, "")).toBe(recent);
		const full = Array.from({ length: MAX_RECENT }, (_unused: undefined, position: number): string => `#00000${String(position)}`);
		expect(rememberColor(full, "#ffffff")).toHaveLength(MAX_RECENT);
	});
});

describe("color picker readers with no colour", (): void => {
	installJsdomUiShims();

	it("lists every format as None", (): void => {
		render(
			<ColorPicker value={null} aria-label="Empty">
				<FormatList />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getAllByText("None").length).toBeGreaterThan(1);
	});

	it("shows no inspector value", (): void => {
		const { container } = render(
			<ColorPicker value={null} aria-label="Empty">
				<span data-testid="inspector">
					<InspectorValue />
				</span>
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);

		expect(container.querySelector("[data-testid=inspector]")?.childElementCount).toBe(0);
	});
});

describe("ColorPicker10Example highlight menu", (): void => {
	installJsdomUiShims();

	it("opens the highlight menu and clears the highlight", (): void => {
		render(<ColorPicker10Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: "Highlight color" });

		act((): void => {
			fireEvent.click(trigger);
		});
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "No highlight" }));
		});

		const mark = document.querySelector("mark");
		expect(mark?.getAttribute("style")).toContain("transparent");
	});

	it("closes the highlight menu again from its own button", (): void => {
		render(<ColorPicker10Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: "Highlight color" });

		act((): void => {
			fireEvent.click(trigger);
		});
		act((): void => {
			fireEvent.click(trigger);
		});

		expect(trigger.getAttribute("aria-expanded")).toBe("false");
	});
});
