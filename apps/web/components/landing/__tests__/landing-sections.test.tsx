// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LandingCallToAction } from "@/components/landing/landing-call-to-action";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingHeader } from "@/components/landing/landing-header";
import { LandingHero } from "@/components/landing/landing-hero";
import { LandingHowItWorks } from "@/components/landing/landing-how-it-works";
import { LandingMerchants } from "@/components/landing/landing-merchants";
import type { FeaturedOffer } from "@/contexts/rewards/lib/featured-offers";

/** The header's sign-in / profile control needs the auth providers — irrelevant to these layout tests. */
vi.mock("@/components/landing/landing-auth-actions", () => ({
	LandingAuthActions: (): null => null,
}));

const SIGN_IN = { label: "Sign in to claim", href: "/auth/login?redirect=%2Fdashboard" };
/** A merchant-picked expiry day (15 Nov 2026), which the reward form sends as 00:00 UTC of that day. */
const EXPIRY_PICKED_DAY = Date.UTC(2026, 10, 15);
/** 14 Nov 2026 16:30 UTC — already 15 Nov (00:30) in Malaysia, where the stores are, but still 14 Nov in UTC and the Americas. */
const EXPIRY_JUST_AFTER_MALAYSIAN_MIDNIGHT = Date.UTC(2026, 10, 14, 16, 30);

/** Zones the server or the visitor's browser may run in — the label must not depend on any of them. */
const RUNTIME_TIME_ZONES: readonly string[] = ["UTC", "America/Los_Angeles", "Asia/Kuala_Lumpur", "Pacific/Kiritimati"];

const OFFERS: readonly FeaturedOffer[] = [
	{
		id: "offer-1",
		title: "Free coffee — Grand Opening",
		merchantName: "Brew & Bean KL",
		category: "cafe",
		coverImageUrl: "https://cdn.example.com/rewards/offer-1/cover.webp",
		coverSources: [{ width: 640, url: "https://cdn.example.com/rewards/offer-1/cover-640.webp" }],
		remaining: 142,
		total: 200,
		expiryDate: EXPIRY_PICKED_DAY,
		endingSoon: true,
	},
	{
		id: "offer-2",
		title: "RM10 off Jonker lunch set",
		merchantName: undefined,
		category: "restaurant",
		coverImageUrl: "https://cdn.example.com/rewards/offer-2/cover.webp",
		coverSources: [{ width: 640, url: "https://cdn.example.com/rewards/offer-2/cover-640.webp" }],
		remaining: 95,
		total: 120,
		expiryDate: EXPIRY_JUST_AFTER_MALAYSIAN_MIDNIGHT,
		endingSoon: false,
	},
];

afterEach(() => {
	cleanup();
	vi.unstubAllEnvs();
});

/** No `<button>` may sit inside an `<a>` (invalid HTML; breaks keyboard and screen-reader semantics). */
function expectNoNestedInteractive(container: HTMLElement): void {
	expect(container.querySelectorAll("a button, button a")).toHaveLength(0);
}

describe("LandingHero", () => {
	it("pitches the product with both calls to action as real links", () => {
		const { container } = render(<LandingHero featuredOffers={OFFERS} liveOfferCount={12} secondaryAction={SIGN_IN} />);

		expect(screen.getByRole("heading", { level: 1, name: "Rewards from the places you already love" })).toBeDefined();
		expect(screen.getByRole("link", { name: "Browse offers" }).getAttribute("href")).toBe("/#rewards");
		expect(screen.getByRole("link", { name: "Sign in to claim" }).getAttribute("href")).toBe(SIGN_IN.href);
		expectNoNestedInteractive(container);
	});

	it("shows the real live-offer count, and a dash when it could not be loaded", () => {
		render(<LandingHero featuredOffers={OFFERS} liveOfferCount={12} secondaryAction={SIGN_IN} />);
		expect(screen.getByText("12")).toBeDefined();
		cleanup();

		render(<LandingHero featuredOffers={OFFERS} liveOfferCount={undefined} secondaryAction={SIGN_IN} />);
		expect(screen.getByText("—")).toBeDefined();
	});

	it("previews each featured offer as a link to its detail page", () => {
		render(<LandingHero featuredOffers={OFFERS} liveOfferCount={12} secondaryAction={SIGN_IN} />);

		const preview = screen.getByRole("region", { name: "Ending soon" });
		const links = within(preview).getAllByRole("link");
		expect(links.map((link) => link.getAttribute("href"))).toEqual(["/rewards/offer-1", "/rewards/offer-2"]);
		expect(within(preview).getByText("Brew & Bean KL")).toBeDefined();
		expect(within(preview).getAllByText("Until 15 Nov")).toHaveLength(2);
	});

	it("shows each featured offer's cover, loading only the first eagerly", () => {
		render(<LandingHero featuredOffers={OFFERS} liveOfferCount={12} secondaryAction={SIGN_IN} />);

		const covers = screen.getByRole("region", { name: "Ending soon" }).querySelectorAll<HTMLImageElement>("a [data-slot=cover-image] img");
		expect([...covers].map((cover) => cover.getAttribute("src"))).toEqual(OFFERS.map((offer) => offer.coverImageUrl));
		expect([...covers].map((cover) => cover.getAttribute("loading"))).toEqual(["eager", "lazy"]);
	});

	it.each(RUNTIME_TIME_ZONES)("dates each offer in Malaysia time whatever zone the server or browser runs in (%s)", (runtimeTimeZone: string) => {
		// Node re-reads TZ whenever it changes, so this switches the runtime zone the way a differently configured server or browser would.
		vi.stubEnv("TZ", runtimeTimeZone);

		render(<LandingHero featuredOffers={OFFERS} liveOfferCount={12} secondaryAction={SIGN_IN} />);

		expect(within(screen.getByRole("region", { name: "Ending soon" })).getAllByText("Until 15 Nov")).toHaveLength(2);
	});

	it("marks only the offers inside the ending-soon window with the urgency badge", () => {
		render(<LandingHero featuredOffers={OFFERS} liveOfferCount={12} secondaryAction={SIGN_IN} />);

		const [first, second] = within(screen.getByRole("region", { name: "Ending soon" })).getAllByRole("link");
		expect(first === undefined ? null : within(first).queryByText("Ending soon")).not.toBeNull();
		expect(second === undefined ? null : within(second).queryByText("Ending soon")).toBeNull();
	});

	it("shows the offers as plain cards — no device mock-up and no drawn underline", () => {
		render(<LandingHero featuredOffers={OFFERS} liveOfferCount={12} secondaryAction={SIGN_IN} />);

		expect(screen.queryByText("9:41")).toBeNull();
		expect(screen.getByRole("heading", { level: 1 }).querySelector("svg")).toBeNull();
	});

	it("hides the preview when there are no claimable offers", () => {
		render(<LandingHero featuredOffers={[]} liveOfferCount={0} secondaryAction={SIGN_IN} />);

		expect(screen.queryByRole("region", { name: "Ending soon" })).toBeNull();
		expect(screen.getByRole("heading", { level: 1 })).toBeDefined();
	});
});

describe("LandingHowItWorks", () => {
	it("lists exactly the three steps, in order, under the #how-it-works anchor", () => {
		const { container } = render(<LandingHowItWorks />);

		const steps = within(screen.getByRole("list")).getAllByRole("listitem");
		expect(steps.map((step) => within(step).getByRole("heading", { level: 3 }).textContent)).toEqual(["Browse as a guest", "Sign in to claim", "Redeem in store"]);
		expect(container.querySelector("#how-it-works")).not.toBeNull();
	});
});

describe("LandingCallToAction", () => {
	it("renders the supplied copy and action as a link", () => {
		const { container } = render(<LandingCallToAction heading="Ready?" description="It takes a minute." action={{ label: "Open my wallet", href: "/dashboard/wallet" }} />);

		expect(screen.getByRole("heading", { level: 2, name: "Ready?" })).toBeDefined();
		expect(screen.getByRole("link", { name: "Open my wallet" }).getAttribute("href")).toBe("/dashboard/wallet");
		expectNoNestedInteractive(container);
	});
});

describe("LandingFooter", () => {
	it("groups links into labelled navigation landmarks", () => {
		render(<LandingFooter />);

		expect(
			within(screen.getByRole("navigation", { name: "Explore" }))
				.getByRole("link", { name: "Browse offers" })
				.getAttribute("href"),
		).toBe("/#rewards");
		expect(
			within(screen.getByRole("navigation", { name: "Your account" }))
				.getByRole("link", { name: "My rewards" })
				.getAttribute("href"),
		).toBe("/dashboard/wallet");
	});
});

describe("LandingHeader", () => {
	function scrollTo(y: number): void {
		act(() => {
			Object.defineProperty(window, "scrollY", { value: y, configurable: true });
			window.dispatchEvent(new Event("scroll"));
		});
	}

	afterEach(() => {
		scrollTo(0);
	});

	it("blends into the hero at the top and detaches (background + border) once scrolled", () => {
		render(<LandingHeader />);
		const header = screen.getByRole("banner");

		expect(header.hasAttribute("data-detached")).toBe(false);
		expect(header.className).toContain("bg-transparent");

		scrollTo(400);
		expect(header.hasAttribute("data-detached")).toBe(true);
		expect(header.className).toContain("backdrop-blur-md");

		scrollTo(0);
		expect(header.hasAttribute("data-detached")).toBe(false);
	});
});

describe("LandingMerchants", () => {
	it("names each merchant (monograms are decorative)", () => {
		render(<LandingMerchants merchantNames={["Brew & Bean KL", "Jonker Street Kitchen"]} />);

		const list = within(screen.getByRole("region", { name: "Offers from local favourites" })).getByRole("list");
		expect(
			within(list)
				.getAllByRole("listitem")
				.map((item) => item.textContent),
		).toEqual(["BBBrew & Bean KL", "JSJonker Street Kitchen"]);
		expect(list.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
	});

	it("renders nothing when no merchant has a live offer", () => {
		const { container } = render(<LandingMerchants merchantNames={[]} />);

		expect(container.innerHTML).toBe("");
	});
});
