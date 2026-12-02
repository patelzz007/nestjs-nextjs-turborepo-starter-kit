// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { RewardInventoryBar } from "@/contexts/rewards/components/detail/inventory-bar";

afterEach(() => {
	cleanup();
});

describe("RewardInventoryBar", () => {
	it("labels the compact count, so it never reads as a bare number", () => {
		render(<RewardInventoryBar compact remaining={28} total={35} />);

		expect(screen.getByText("28 left")).toBeDefined();
	});

	it("states remaining of total in the full variant", () => {
		render(<RewardInventoryBar remaining={28} total={35} />);

		expect(screen.getByText("28 of 35 left")).toBeDefined();
	});

	it("hides the purely visual bar from assistive technology (the text carries the meaning)", () => {
		const { container } = render(<RewardInventoryBar compact remaining={2} total={40} />);

		expect(container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style")).toContain("width: 5%");
	});

	it.each([true, false])("turns the bar amber for low stock, the last unit of a large stock included (compact: %s)", (compact) => {
		const { container } = render(<RewardInventoryBar compact={compact} remaining={1} total={1_000} />);

		expect(container.querySelector('[aria-hidden="true"] > div')?.className).toContain("bg-warning");
	});

	it.each([true, false])("keeps the bar in the primary colour while stock is plentiful (compact: %s)", (compact) => {
		const { container } = render(<RewardInventoryBar compact={compact} remaining={50} total={100} />);

		const bar = container.querySelector('[aria-hidden="true"] > div');
		expect(bar?.className).toContain("bg-primary");
		expect(bar?.getAttribute("style")).toContain("width: 50%");
	});

	it("draws an empty bar for an offer without a stock total", () => {
		const { container } = render(<RewardInventoryBar remaining={0} total={0} />);

		expect(container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style")).toContain("width: 0%");
	});
});
