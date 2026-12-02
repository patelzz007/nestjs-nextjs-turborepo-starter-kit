// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MerchantOnboardingStepper, type MerchantOnboardingStep } from "../stepper";

const STEPS: readonly MerchantOnboardingStep[] = [
	{ id: "business", label: "Business", description: "Registered details" },
	{ id: "registration", label: "Registration", description: "SSM & tax ID" },
	{ id: "documents", label: "Documents", description: "Upload certificates" },
];

afterEach((): void => {
	cleanup();
});

describe("MerchantOnboardingStepper", () => {
	it("names the current step and its place, filling the bar up to it and marking each step's state", () => {
		render(<MerchantOnboardingStepper steps={STEPS} currentStepId="registration" completedStepIds={new Set(["business"])} />);

		expect(screen.getByRole("navigation", { name: "Onboarding step 2 of 3: Registration" })).toBeTruthy();
		const items = screen.getAllByRole("listitem");
		expect(items.map((item: HTMLElement) => item.textContent)).toEqual(["Business (completed)", "Registration (current)", "Documents"]);
		expect(items.map((item: HTMLElement) => item.className.includes("bg-primary"))).toEqual([true, true, false]);
		expect(items.map((item: HTMLElement) => item.getAttribute("aria-current"))).toEqual([null, "step", null]);
	});

	it("starts at the first step when the current one is unknown", () => {
		render(<MerchantOnboardingStepper steps={STEPS} currentStepId="unknown" completedStepIds={new Set()} />);

		expect(screen.getByText("1 / 3", { normalizer: (text: string) => text.replace(/\s+/gu, " ").trim() })).toBeTruthy();
	});

	it("draws nothing without steps", () => {
		const { container } = render(<MerchantOnboardingStepper steps={[]} currentStepId="business" completedStepIds={new Set()} />);

		expect(container.innerHTML).toBe("");
	});
});
