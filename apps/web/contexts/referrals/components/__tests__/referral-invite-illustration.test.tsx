// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { ReferralInviteIllustration } from "@/contexts/referrals/components/referral-invite-illustration";

afterEach((): void => {
	cleanup();
});

/** Every literal colour the drawing could carry — it must use theme tokens and `currentColor` only. */
function paintValues(svg: SVGSVGElement): readonly string[] {
	return [...svg.querySelectorAll("[fill], [stroke]")].flatMap((element) =>
		[element.getAttribute("fill"), element.getAttribute("stroke")].filter((value): value is string => value !== null && value !== "none"),
	);
}

describe("ReferralInviteIllustration", () => {
	it("is decorative, hidden from assistive technology", () => {
		const { container } = render(<ReferralInviteIllustration />);

		expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
	});

	it("paints only with theme tokens and the brand currentColor, so it follows every theme", () => {
		const { container } = render(<ReferralInviteIllustration />);
		const svg = container.querySelector("svg");
		if (svg === null) throw new Error("the illustration did not render");

		for (const value of paintValues(svg)) {
			expect(value).toMatch(/^(currentColor|var\(--[a-z-]+\))$/);
		}
		expect(svg.getAttribute("class")).toContain("text-primary");
	});

	it("merges a caller's class names", () => {
		const { container } = render(<ReferralInviteIllustration className="w-40" />);

		expect(container.querySelector("svg")?.getAttribute("class")).toContain("w-40");
	});
});
