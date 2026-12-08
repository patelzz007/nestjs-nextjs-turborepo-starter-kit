// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { RewardCard } from "@/contexts/rewards/components/browse/card";
import { buildRewardResponse, FIXTURE_COVER_IMAGE_URL } from "@/testing/reward";

const LOGO_URL = "https://cdn.example.com/tenants/brew-bean/logo.png";

afterEach((): void => {
	cleanup();
});

function merchantMark(container: HTMLElement): Element | null {
	return container.querySelector("[data-slot=entity-avatar]");
}

describe("RewardCard merchant identity", () => {
	it("shows the merchant's logo next to the shop name", () => {
		const { container } = render(<RewardCard reward={buildRewardResponse({ tenantLogoUrl: LOGO_URL })} />);

		expect(screen.getByText("Brew & Bean KL")).toBeDefined();
		expect(merchantMark(container)?.querySelector("img")?.getAttribute("src")).toBe(LOGO_URL);
	});

	it("shows a monogram of the shop name when the merchant has no logo", () => {
		const { container } = render(<RewardCard reward={buildRewardResponse({ tenantLogoUrl: null })} />);

		expect(screen.getByText("BK")).toBeDefined();
		expect(merchantMark(container)?.querySelector("img")).toBeNull();
	});

	it("keeps the mark decorative because the shop name is rendered as text beside it", () => {
		const { container } = render(<RewardCard reward={buildRewardResponse({ tenantLogoUrl: LOGO_URL })} />);

		expect(merchantMark(container)?.getAttribute("aria-hidden")).toBe("true");
		expect(screen.getAllByText("Brew & Bean KL")).toHaveLength(1);
	});

	it("falls back to the category glyph when the reward carries no merchant", () => {
		const { tenantName, ...anonymousReward } = buildRewardResponse();
		const { container } = render(<RewardCard reward={anonymousReward} />);

		expect(merchantMark(container)).toBeNull();
		expect(screen.queryByText("BK")).toBeNull();
	});
});

function coverImage(container: HTMLElement): HTMLImageElement | null {
	return container.querySelector("[data-slot=cover-image] img");
}

describe("RewardCard cover", () => {
	it("leads the card with the reward's cover, decorative because the title sits below it", () => {
		const { container } = render(<RewardCard reward={buildRewardResponse()} />);

		expect(coverImage(container)?.getAttribute("src")).toBe(FIXTURE_COVER_IMAGE_URL);
		expect(coverImage(container)?.getAttribute("alt")).toBe("");
		expect(container.querySelector("article")?.firstElementChild?.querySelector("[data-slot=cover-image]")).not.toBeNull();
	});

	it("lazy-loads the cover unless the card is marked as the above-the-fold priority", () => {
		const { container } = render(<RewardCard reward={buildRewardResponse()} />);
		expect(coverImage(container)?.getAttribute("loading")).toBe("lazy");
		cleanup();

		const { container: priorityContainer } = render(<RewardCard reward={buildRewardResponse()} priority />);
		expect(coverImage(priorityContainer)?.getAttribute("loading")).toBe("eager");
	});

	it("keeps the merchant's mark beside the cover", () => {
		const { container } = render(<RewardCard reward={buildRewardResponse({ tenantLogoUrl: LOGO_URL })} />);

		expect(coverImage(container)).not.toBeNull();
		expect(merchantMark(container)?.querySelector("img")?.getAttribute("src")).toBe(LOGO_URL);
	});

	it("marks a sold-out offer on its cover", () => {
		render(<RewardCard reward={buildRewardResponse({ quantityRemaining: 0 })} />);

		expect(screen.getByText("Sold out")).toBeDefined();
		expect(screen.getByText("Unavailable")).toBeDefined();
		expect(screen.queryByText("Almost gone")).toBeNull();
	});

	it("marks an offer with a fifth or less left as almost gone", () => {
		render(<RewardCard reward={buildRewardResponse({ quantityRemaining: 4, quantityTotal: 20 })} />);

		expect(screen.getByText("Almost gone")).toBeDefined();
	});

	it("still marks the last unit of a large stock, whose share rounds to 0%", () => {
		render(<RewardCard reward={buildRewardResponse({ quantityRemaining: 1, quantityTotal: 1_000 })} />);

		expect(screen.getByText("Almost gone")).toBeDefined();
	});

	it("does not call a well-stocked offer almost gone", () => {
		render(<RewardCard reward={buildRewardResponse({ quantityRemaining: 50, quantityTotal: 100 })} />);

		expect(screen.queryByText("Almost gone")).toBeNull();
	});
});

describe("RewardCard action", () => {
	it("makes the whole card one link named by the offer's title, with no separate button", () => {
		const reward = buildRewardResponse();
		const { container } = render(<RewardCard reward={reward} detailPathPrefix="/rewards" />);

		const links = screen.getAllByRole("link");
		expect(links.map((link) => link.getAttribute("href"))).toEqual([`/rewards/${reward.id}`]);
		expect(screen.getByRole("link", { name: reward.title }).closest("h2")).not.toBeNull();
		// The link's pseudo-element covers the card; the card is its positioned containing block.
		expect(screen.getByRole("link", { name: reward.title }).className).toContain("after:absolute");
		expect(container.querySelector("article")?.className).toContain("relative");
		expect(screen.queryByRole("button")).toBeNull();
		expect(screen.queryByText("View offer")).toBeNull();
	});

	it("links a sold-out offer nowhere and says it is unavailable", () => {
		const reward = buildRewardResponse({ quantityRemaining: 0 });
		render(<RewardCard reward={reward} />);

		expect(screen.queryByRole("link")).toBeNull();
		expect(screen.getByRole("heading", { level: 2, name: reward.title })).toBeDefined();
		expect(screen.getByText("Unavailable")).toBeDefined();
	});

	it("still opens a locked offer, saying how to unlock it", () => {
		const reward = buildRewardResponse({ minimumTier: "GOLD" });
		render(<RewardCard reward={reward} viewerTier="SILVER" />);

		expect(screen.getByRole("link", { name: reward.title })).toBeDefined();
		expect(screen.getByText("See how to unlock")).toBeDefined();
	});

	it("adds no unlock or unavailable line to an open offer", () => {
		render(<RewardCard reward={buildRewardResponse()} />);

		expect(screen.queryByText("See how to unlock")).toBeNull();
		expect(screen.queryByText("Unavailable")).toBeNull();
	});
});

describe("RewardCard audience", () => {
	it("marks a reward the merchant gave the viewer as just for them", () => {
		render(<RewardCard reward={buildRewardResponse({ audienceType: "SELECTED_CUSTOMERS" })} />);

		expect(screen.getByText("Just for you")).toBeDefined();
	});

	it("carries no such mark on a reward for everyone", () => {
		render(<RewardCard reward={buildRewardResponse({ audienceType: "EVERYONE" })} />);

		expect(screen.queryByText("Just for you")).toBeNull();
	});
});
