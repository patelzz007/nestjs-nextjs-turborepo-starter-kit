// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { RewardListRow } from "@/contexts/rewards/components/browse/list-row";
import { buildRewardResponse, FIXTURE_COVER_IMAGE_URL } from "@/testing/reward";

const LOGO_URL = "https://cdn.example.com/tenants/brew-bean/logo.png";

afterEach((): void => {
	cleanup();
});

function merchantMark(container: HTMLElement): Element | null {
	return container.querySelector("[data-slot=entity-avatar]");
}

describe("RewardListRow merchant identity", () => {
	it("leads the row with the merchant's logo", () => {
		const { container } = render(<RewardListRow reward={buildRewardResponse({ tenantLogoUrl: LOGO_URL })} />);

		expect(merchantMark(container)?.querySelector("img")?.getAttribute("src")).toBe(LOGO_URL);
	});

	it("leads the row with a monogram when the merchant has no logo, and names the shop under the title", () => {
		const { container } = render(<RewardListRow reward={buildRewardResponse({ tenantLogoUrl: null })} />);

		expect(screen.getByText("BK")).toBeDefined();
		expect(merchantMark(container)?.getAttribute("aria-hidden")).toBe("true");
		expect(screen.getByText("Brew & Bean KL")).toBeDefined();
		expect(screen.getByText("Free item")).toBeDefined();
		expect(screen.getByText(/^Until /)).toBeDefined();
	});
});

describe("RewardListRow cover", () => {
	it("starts the row with a lazy-loaded cover thumbnail carrying the merchant's mark", () => {
		const { container } = render(<RewardListRow reward={buildRewardResponse({ tenantLogoUrl: LOGO_URL })} />);

		const thumbnail = container.querySelector("article")?.firstElementChild;
		const cover = thumbnail?.querySelector<HTMLImageElement>("[data-slot=cover-image] img");
		expect(cover?.getAttribute("src")).toBe(FIXTURE_COVER_IMAGE_URL);
		expect(cover?.getAttribute("alt")).toBe("");
		expect(cover?.getAttribute("loading")).toBe("lazy");
		expect(thumbnail?.querySelector("[data-slot=entity-avatar]")).not.toBeNull();
	});
});

describe("RewardListRow action", () => {
	it("shows the action's text at every width, with no trailing arrow icon", () => {
		const reward = buildRewardResponse();
		render(<RewardListRow reward={reward} />);

		const action = screen.getByRole("link", { name: `View ${reward.title}` });
		expect(action.textContent).toBe("View");
		expect(action.querySelector("svg")).toBeNull();
	});
});

describe("RewardListRow stock", () => {
	it("flags an offer with a fifth or less left as low", () => {
		render(<RewardListRow reward={buildRewardResponse({ quantityRemaining: 3, quantityTotal: 20 })} />);

		expect(screen.getByText("Low")).toBeDefined();
		expect(screen.queryByText("Sold out")).toBeNull();
	});

	it("still flags the last unit of a large stock, whose share rounds to 0%", () => {
		render(<RewardListRow reward={buildRewardResponse({ quantityRemaining: 1, quantityTotal: 1_000 })} />);

		expect(screen.getByText("Low")).toBeDefined();
	});

	it("does not call a well-stocked offer low", () => {
		render(<RewardListRow reward={buildRewardResponse({ quantityRemaining: 50, quantityTotal: 100 })} />);

		expect(screen.queryByText("Low")).toBeNull();
	});

	it("shows a sold-out offer as unavailable, never as low, with its link switched off", () => {
		const reward = buildRewardResponse({ quantityRemaining: 0, quantityTotal: 100 });
		const { container } = render(<RewardListRow reward={reward} />);

		expect(screen.getByText("Sold out")).toBeDefined();
		expect(screen.queryByText("Low")).toBeNull();
		const action = screen.getByRole("link", { name: `${reward.title} unavailable` });
		expect(action.textContent).toBe("Unavailable");
		expect(action.getAttribute("aria-disabled")).toBe("true");
		expect(container.querySelector("article")?.className).toContain("opacity-80");
	});
});

describe("RewardListRow tiers", () => {
	it("marks a reward above the viewer's tier and offers to show how to unlock it", () => {
		const reward = buildRewardResponse({ minimumTier: "GOLD" });
		render(<RewardListRow reward={reward} viewerTier="BRONZE" />);

		const action = screen.getByRole("link", { name: `See how to unlock ${reward.title}` });
		expect(action.textContent).toBe("Unlock");
	});

	it("links to the detail page under the prefix it is given", () => {
		const reward = buildRewardResponse();
		render(<RewardListRow reward={reward} detailPathPrefix="/rewards" />);

		expect(screen.getByRole("link", { name: `View ${reward.title}` }).getAttribute("href")).toBe(`/rewards/${reward.id}`);
	});

	it("leaves the merchant line out when the reward has no merchant name", () => {
		render(<RewardListRow reward={buildRewardResponse({ tenantName: undefined })} />);

		expect(screen.queryByText("Brew & Bean KL")).toBeNull();
	});
});

describe("RewardListRow audience", () => {
	it("marks a reward the merchant gave the viewer as just for them", () => {
		render(<RewardListRow reward={buildRewardResponse({ audienceType: "SELECTED_CUSTOMERS" })} />);

		expect(screen.getByText("Just for you")).toBeDefined();
	});
});
