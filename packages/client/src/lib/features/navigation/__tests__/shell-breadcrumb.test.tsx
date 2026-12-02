// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { BreadcrumbStatus } from "@workspace/ui/components/breadcrumb-context";
import { toastMessage } from "@workspace/ui/components/toast";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { installDesktopMatchMedia } from "@workspace/ui/testing/desktop-match-media";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { Gift, Home } from "lucide-react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ShellBreadcrumb } from "../shell-breadcrumb";

const READY: BreadcrumbStatus = {
	kind: "ready",
	items: [
		{ label: "Home", href: "/dashboard", icon: Home },
		{ label: "Rewards", icon: Gift },
	],
};

beforeAll(() => {
	installDesktopMatchMedia();
});

afterEach(() => {
	cleanup();
});

describe("ShellBreadcrumb", () => {
	it("renders the trail with Next.js links, the last crumb as the current page", () => {
		render(<ShellBreadcrumb status={READY} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/dashboard");
		expect(screen.getByText("Rewards").closest("[aria-current='page']")).not.toBeNull();
	});

	it("shows the crumbs the app passes instead of the status's own (e.g. links the session may not open removed)", () => {
		render(<ShellBreadcrumb status={READY} items={[{ label: "Home", icon: Home }]} />, { wrapper: UiKitTestProviders });

		expect(screen.queryByRole("link", { name: "Home" })).toBeNull();
		expect(screen.queryByText("Rewards")).toBeNull();
	});

	it.each([
		["copied", (): Promise<void> => Promise.resolve(), "success"],
		["could not be copied", (): Promise<void> => Promise.reject(new Error("denied")), "error"],
	] satisfies [string, () => Promise<void>, "success" | "error"][])("tells the person the link was %s", async (_case, writeText, outcome) => {
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
		const toasts = { success: vi.spyOn(toastMessage, "success").mockReturnValue("toast"), error: vi.spyOn(toastMessage, "error").mockReturnValue("toast") };
		render(<ShellBreadcrumb status={READY} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: UI_KIT_LABELS_EN.breadcrumbTrail.copyLink }));

		await waitFor((): void => {
			expect(toasts[outcome]).toHaveBeenCalledTimes(1);
		});
		vi.restoreAllMocks();
	});

	it("says why the trail could not load", () => {
		render(<ShellBreadcrumb status={{ kind: "error", message: "No such page" }} />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("No such page")).toBeTruthy();
	});

	it("keeps a shorter trail on a phone, folding the middle crumbs away", () => {
		const desktop = window.matchMedia;
		const phone = vi.spyOn(window, "matchMedia").mockImplementation((): MediaQueryList => desktop("(max-width: 1px)"));
		const items = ["One", "Two", "Three", "Four"].map((label: string) => ({ label, href: `/${label}`, icon: Home }));
		render(<ShellBreadcrumb status={{ kind: "ready", items }} />, { wrapper: UiKitTestProviders });

		expect(screen.queryByText("Two")).toBeNull();
		expect(screen.getByText("Four")).toBeTruthy();
		phone.mockRestore();
	});

	it("renders nothing on a route without a trail", () => {
		const { container } = render(<ShellBreadcrumb status={{ kind: "ready", items: [] }} />, { wrapper: UiKitTestProviders });

		expect(container.querySelector("nav")).toBeNull();
	});
});
