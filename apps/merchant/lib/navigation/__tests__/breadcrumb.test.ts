import { describe, expect, it } from "vitest";

import { resolveMerchantTrail } from "@/lib/navigation/breadcrumb";
import { translateSidebarMenu } from "@workspace/client/lib/sidebar/sidebar-menu-labels";
import { MERCHANT_SIDEBAR_LABELS } from "@/lib/navigation/sidebar-labels";
import { MERCHANT_SIDEBAR_MENU } from "@/lib/navigation/sidebar-menu";
import { createMerchantNavHrefResolver } from "@/lib/navigation/resolve-nav-href";
import { tenantRoutes } from "@/lib/routes";

const SLUG = "acme-coffee";
const routes = tenantRoutes(SLUG);
const resolveHref = createMerchantNavHrefResolver(SLUG);

function trailOf(pathname: string): readonly { readonly label: string; readonly href: string | undefined }[] {
	return resolveMerchantTrail(pathname, resolveHref).map((item) => ({ label: item.label, href: item.href }));
}

describe("resolveMerchantTrail", () => {
	it("names the dashboard", () => {
		expect(trailOf(routes.dashboard)).toEqual([{ label: "Dashboard", href: undefined }]);
	});

	it("nests a settings page under the Settings section", () => {
		expect(trailOf(routes.settings.team)).toEqual([
			{ label: "Settings", href: routes.settings.index },
			{ label: "Team", href: undefined },
		]);
	});

	it("names the personal account page", () => {
		expect(trailOf(routes.account)).toEqual([{ label: "Account", href: undefined }]);
	});

	it("roots a reward page in the rewards list", () => {
		expect(trailOf(routes.rewards.detail("reward-1"))).toEqual([
			{ label: "Rewards", href: undefined },
			{ label: "My Rewards", href: routes.rewards.list },
			{ label: "Reward", href: undefined },
		]);
	});

	it("puts a reward's edit page under the reward, named by its page rather than the raw id", () => {
		expect(trailOf(routes.rewards.edit("reward-1"))).toEqual([
			{ label: "Rewards", href: undefined },
			{ label: "My Rewards", href: routes.rewards.list },
			{ label: "Reward", href: routes.rewards.detail("reward-1") },
			{ label: "Edit reward", href: undefined },
		]);
	});

	it("links an unknown tenant page back to the tenant root", () => {
		expect(trailOf(`${routes.root}/not-a-page`)).toEqual([{ label: "Dashboard", href: routes.root }]);
	});

	it("names no crumb for an unknown page below a menu page, and reads a path outside any store as it is", () => {
		const belowRewards = trailOf(`${routes.rewards.list}/reward-1/not-a-page`);
		expect(belowRewards.map((item) => item.label)).not.toContain("not-a-page");
		expect(trailOf("/onboarding").length).toBeGreaterThan(0);
	});
});

describe("resolveMerchantTrail in another language (enhancement 5.12)", () => {
	it("names every crumb as the translated sidebar does, keeping the links", () => {
		const malay = translateSidebarMenu(MERCHANT_SIDEBAR_MENU, MERCHANT_SIDEBAR_LABELS, "ms");
		const english = resolveMerchantTrail(routes.rewards.list, resolveHref);
		const trail = resolveMerchantTrail(routes.rewards.list, resolveHref, malay, "ms");
		expect(trail.map((item) => item.href)).toEqual(english.map((item) => item.href));
		expect(trail.map((item) => item.label)).not.toEqual(english.map((item) => item.label));
		expect(trail.map((item) => item.label)).toContain("Ganjaran");
	});
});
