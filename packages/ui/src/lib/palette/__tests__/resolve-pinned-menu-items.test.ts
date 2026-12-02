// Pinned palette URLs become the sidebar's favourites in the order they were pinned: each URL once, and a pin whose
// page is gone (or never existed) is skipped. The palette's item and recent-search shapes reject unknown keys.
import { describe, expect, it } from "vitest";

import { resolvePinnedMenuItems } from "../resolve-pinned-menu-items";
import { PaletteRecentSearchSchema, PaletteSearchableItemSchema, type PaletteSearchableItem } from "../types";

function item(title: string): PaletteSearchableItem {
	return { id: title.toLowerCase(), title, url: `/${title.toLowerCase()}`, section: "Main", breadcrumb: [] };
}

const USERS = item("Users");
const BILLING = item("Billing");

describe("resolvePinnedMenuItems", () => {
	it("keeps the pinned order, each page once, and skips a pin that matches no page", () => {
		expect(resolvePinnedMenuItems(["/billing", "/gone", "/users", "/billing"], [USERS, BILLING])).toEqual([BILLING, USERS]);
	});

	it("gives no favourites without pins", () => {
		expect(resolvePinnedMenuItems([], [USERS])).toEqual([]);
	});
});

describe("palette shapes", () => {
	it("accept a searchable item and a recent search, and refuse an unknown key", () => {
		expect(PaletteSearchableItemSchema.safeParse(USERS).success).toBe(true);
		expect(PaletteRecentSearchSchema.safeParse({ title: "Users", url: "/users", section: "Main" }).success).toBe(true);
		expect(PaletteRecentSearchSchema.safeParse({ title: "Users", url: "/users", section: "Main", extra: true }).success).toBe(false);
	});
});
