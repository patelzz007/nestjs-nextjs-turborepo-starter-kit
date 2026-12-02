// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AdminNotFoundContent } from "../not-found-content";

afterEach((): void => {
	cleanup();
});

describe("AdminNotFoundContent", () => {
	it("says the page was not found, with a link back, when nothing more specific is given", () => {
		render(<AdminNotFoundContent backHref="/" backLabel="Back to the dashboard" />);

		expect(screen.getByText("Page not found")).toBeTruthy();
		expect(screen.getByText("The page you're looking for doesn't exist or may have been moved.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Back to the dashboard" }).getAttribute("href")).toBe("/");
	});

	it("names what was missing when told", () => {
		render(<AdminNotFoundContent title="Merchant not found" message="No merchant has this id." backHref="/merchants" backLabel="Back to merchants" />);

		expect(screen.getByText("Merchant not found")).toBeTruthy();
		expect(screen.getByText("No merchant has this id.")).toBeTruthy();
	});
});
