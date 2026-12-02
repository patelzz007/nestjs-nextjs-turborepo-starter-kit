import { describe, expect, it } from "vitest";

import { buildSidebarView, computeRouteState, filterItemsBySearch, isRouteActive, type SidebarMenuDataLike, type SidebarMenuItemLike } from "../menu-view";

/** Merchant-style branch: the parent shares its URL with its first child. */
const REWARDS_MENU: readonly SidebarMenuItemLike[] = [
	{
		id: "rewards-my-rewards",
		title: "My Rewards",
		url: "/t/jonker-street-kitchen/rewards",
		children: [
			{ id: "rewards-all-rewards", title: "All Rewards", url: "/t/jonker-street-kitchen/rewards" },
			{ id: "rewards-create-new", title: "Create New", url: "/t/jonker-street-kitchen/rewards/new" },
		],
	},
];

const NESTED_MENU: readonly SidebarMenuItemLike[] = [
	{
		id: "settings",
		title: "Settings",
		url: "/settings",
		children: [
			{ id: "settings-general", title: "General", url: "/settings/general" },
			{ id: "settings-security", title: "Security", url: "/settings/security" },
		],
	},
];

describe("isRouteActive", () => {
	it("matches the root exactly and nested routes below a parent", () => {
		expect(isRouteActive("/", "/")).toBe(true);
		expect(isRouteActive("/", "/users")).toBe(false);
		expect(isRouteActive("/settings", "/settings/general")).toBe(true);
		expect(isRouteActive("/tenant", "/tenants")).toBe(false);
		expect(isRouteActive("#", "/")).toBe(false);
	});
});

describe("computeRouteState", () => {
	it("highlights only the child when a parent shares its URL (reported merchant bug)", () => {
		const { activeItems, autoExpandedItems } = computeRouteState(REWARDS_MENU, "/t/jonker-street-kitchen/rewards");

		expect(activeItems["rewards-all-rewards"]).toBe(true);
		// The parent/grandparent must NOT be highlighted alongside it…
		expect(activeItems["rewards-my-rewards"]).toBeUndefined();
		expect(activeItems["rewards-create-new"]).toBeUndefined();
		// …but the branch still auto-expands so the active leaf is reachable.
		expect(autoExpandedItems["rewards-my-rewards"]).toBe(true);
	});

	it("never highlights ancestors of the active page", () => {
		const { activeItems, autoExpandedItems } = computeRouteState(NESTED_MENU, "/settings/general");

		expect(activeItems["settings-general"]).toBe(true);
		expect(activeItems.settings).toBeUndefined();
		expect(autoExpandedItems.settings).toBe(true);
	});

	it("keeps the parent active only when no child matches the route", () => {
		const { activeItems } = computeRouteState(NESTED_MENU, "/settings/unmapped-detail");

		expect(activeItems.settings).toBe(true);
		expect(activeItems["settings-general"]).toBeUndefined();
	});

	it("lights the closest child (not the parent) on unmapped detail pages", () => {
		const { activeItems, autoExpandedItems } = computeRouteState(REWARDS_MENU, "/t/jonker-street-kitchen/rewards/abc123");

		// No entry points exactly at this URL → the single closest match wins:
		// the child "All Rewards" (same URL, deeper) beats its parent.
		expect(activeItems["rewards-all-rewards"]).toBe(true);
		expect(activeItems["rewards-my-rewards"]).toBeUndefined();
		expect(activeItems["rewards-create-new"]).toBeUndefined();
		expect(autoExpandedItems["rewards-my-rewards"]).toBe(true);
	});

	it("prefers the closest child over the parent on nested unmapped pages", () => {
		const { activeItems, autoExpandedItems } = computeRouteState(NESTED_MENU, "/settings/general/advanced");

		// "/settings/general" is a longer (closer) prefix than "/settings".
		expect(activeItems["settings-general"]).toBe(true);
		expect(activeItems.settings).toBeUndefined();
		expect(autoExpandedItems.settings).toBe(true);
	});

	it("lights exact-page aliases in other branches, but never their parents", () => {
		const menu: readonly SidebarMenuItemLike[] = [
			{ id: "dashboard", title: "Dashboard", url: "/dashboard" },
			{ id: "discover", title: "Discover", url: "/dashboard", children: [{ id: "browse-all", title: "Browse All", url: "/dashboard" }] },
		];
		const { activeItems } = computeRouteState(menu, "/dashboard");

		expect(activeItems.dashboard).toBe(true);
		expect(activeItems["browse-all"]).toBe(true);
		expect(activeItems.discover).toBeUndefined();
	});

	it("picks one global closest match on unmapped pages (shallow aliases stay dark)", () => {
		const menu: readonly SidebarMenuItemLike[] = [
			{ id: "dashboard", title: "Dashboard", url: "/dashboard" },
			{ id: "my-wallet", title: "My Wallet", url: "/dashboard/claims", children: [{ id: "active-rewards", title: "Active Rewards", url: "/dashboard/claims" }] },
		];
		const { activeItems, autoExpandedItems } = computeRouteState(menu, "/dashboard/claims/expired-otp");

		expect(activeItems["active-rewards"]).toBe(true);
		expect(activeItems["my-wallet"]).toBeUndefined();
		expect(activeItems.dashboard).toBeUndefined();
		expect(autoExpandedItems["my-wallet"]).toBe(true);
	});

	it("keeps the first of two equally close entries in one branch, and a closer match over a later, looser one", () => {
		const twins: readonly SidebarMenuItemLike[] = [
			{
				id: "reports",
				title: "Reports",
				url: "/reports",
				children: [
					{ id: "monthly", title: "Monthly", url: "/reports/all" },
					{ id: "all", title: "All", url: "/reports/all" },
				],
			},
		];
		expect(computeRouteState(twins, "/reports/all").activeItems).toStrictEqual({ monthly: true });

		const deepFirst: readonly SidebarMenuItemLike[] = [
			{ id: "claims", title: "Claims", url: "/dashboard/claims" },
			{ id: "dashboard", title: "Dashboard", url: "/dashboard" },
		];
		expect(computeRouteState(deepFirst, "/dashboard/claims/42").activeItems).toStrictEqual({ claims: true });
	});

	it("never highlights disabled items", () => {
		const menu: readonly SidebarMenuItemLike[] = [
			{ id: "docs", title: "Docs", url: "/docs", children: [{ id: "docs-alpha", title: "Alpha", url: "/docs/alpha", disabled: true }] },
		];
		const { activeItems, autoExpandedItems } = computeRouteState(menu, "/docs/alpha");

		expect(activeItems["docs-alpha"]).toBeUndefined();
		expect(autoExpandedItems.docs).toBeUndefined();
		expect(activeItems.docs).toBe(true);
	});
});

describe("buildSidebarView", () => {
	it("derives deepest-match route state from the full menu", () => {
		const view = buildSidebarView({
			menu: {
				sections: [{ title: "Rewards", items: REWARDS_MENU }],
				bottomItems: [],
			},
			pathname: "/t/jonker-street-kitchen/rewards",
			sectionOrder: null,
			searchQuery: "",
		});

		expect(view.routeState.activeItems["rewards-all-rewards"]).toBe(true);
		expect(view.routeState.activeItems["rewards-my-rewards"]).toBeUndefined();
		expect(view.noResults).toBe(false);
	});
});

describe("buildSidebarView section keys (enhancement 5.12)", () => {
	const ITEM: SidebarMenuItemLike = { id: "a", title: "A", url: "/a" };

	it("orders sections by their stable key, so a saved order holds whatever language the titles are in", () => {
		const view = buildSidebarView({
			menu: {
				sections: [
					{ title: "Utama", key: "Main", items: [ITEM] },
					{ title: "Platform", key: "Platform", items: [{ ...ITEM, id: "b", url: "/b" }] },
				],
				bottomItems: [],
			},
			pathname: "/",
			sectionOrder: ["Platform", "Main"],
			searchQuery: "",
		});
		expect(view.sections.map((section) => section.title)).toStrictEqual(["Platform", "Utama"]);
		expect(view.sectionKeys).toStrictEqual(["Platform", "Main"]);
	});

	it("keys a section by its title when it has no key of its own", () => {
		const view = buildSidebarView({ menu: { sections: [{ title: "Main", items: [ITEM] }], bottomItems: [] }, pathname: "/", sectionOrder: null, searchQuery: "" });
		expect(view.sectionKeys).toStrictEqual(["Main"]);
	});
});

describe("filterItemsBySearch", () => {
	const ITEMS: readonly SidebarMenuItemLike[] = [
		{ id: "users", title: "Users", url: "/users", icon: "users", children: [{ id: "invites", title: "Invites", url: "/users/invites" }] },
		{ id: "billing", title: "Billing", url: "/billing", children: [{ id: "plans", title: "Plans", url: "/billing/plans" }] },
		{ id: "soon", title: "Reports", url: "/reports", disabled: true, children: [{ id: "exports", title: "Exports", url: "/reports/exports" }] },
	];

	it("keeps everything for a blank search", () => {
		expect(filterItemsBySearch(ITEMS, "   ")).toBe(ITEMS);
	});

	it("keeps a parent through a matching child, showing only the children that match", () => {
		expect(filterItemsBySearch(ITEMS, "plans")).toEqual([{ ...ITEMS.at(1), children: [{ id: "plans", title: "Plans", url: "/billing/plans" }] }]);
	});

	it("keeps a matching parent with all its children, matching every word against title, address and icon", () => {
		expect(filterItemsBySearch(ITEMS, "USERS /users")).toEqual([ITEMS.at(0)]);
	});

	it("matches a disabled item by its own title only, never through its children", () => {
		expect(filterItemsBySearch(ITEMS, "reports")).toStrictEqual([ITEMS.at(2)]);
		expect(filterItemsBySearch(ITEMS, "exports")).toStrictEqual([]);
	});
});

describe("buildSidebarView ordering and search", () => {
	const MENU: SidebarMenuDataLike = {
		sections: [
			{ title: "Main", items: [{ id: "home", title: "Home", url: "/" }] },
			{ title: "People", items: [{ id: "users", title: "Users", url: "/users" }] },
			{ title: "Money", items: [{ id: "billing", title: "Billing", url: "/billing" }] },
		],
		bottomItems: [{ id: "help", title: "Help", url: "/help" }],
	};

	it("orders the saved sections first, then any it does not know in their own order", () => {
		const view = buildSidebarView({ menu: MENU, pathname: "/", sectionOrder: ["Money"], searchQuery: "" });

		expect(view.sections.map((section) => section.key)).toStrictEqual(["Money", "Main", "People"]);
		expect(buildSidebarView({ menu: MENU, pathname: "/", sectionOrder: ["People", "Main"], searchQuery: "" }).sections.map((section) => section.key)).toStrictEqual([
			"People",
			"Main",
			"Money",
		]);
	});

	it("says there are no results only when no section and no bottom item matches", () => {
		expect(buildSidebarView({ menu: MENU, pathname: "/", sectionOrder: null, searchQuery: "nothing" }).noResults).toBe(true);
		expect(buildSidebarView({ menu: MENU, pathname: "/", sectionOrder: null, searchQuery: "help" }).noResults).toBe(false);
	});
});
