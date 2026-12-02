// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MERCHANT_NAV_ITEMS } from "@/lib/navigation/nav-items";
import { renderMerchantPaletteIcon } from "@/lib/palette/nav-items";

describe("renderMerchantPaletteIcon", () => {
	it("draws a menu entry's own icon, hidden from screen readers", () => {
		const [first] = MERCHANT_NAV_ITEMS;
		const { container } = render(<>{renderMerchantPaletteIcon(first?.id, "size-4")}</>);

		expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
	});

	it("draws nothing for an entry without an icon key, or one no menu entry has", () => {
		expect(renderMerchantPaletteIcon(undefined, "size-4")).toBeNull();
		expect(renderMerchantPaletteIcon("not-a-menu-entry", "size-4")).toBeNull();
	});
});
