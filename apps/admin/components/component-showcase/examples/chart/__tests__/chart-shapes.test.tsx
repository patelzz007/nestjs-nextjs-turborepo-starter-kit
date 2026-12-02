// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { createDonutCenterLabel } from "@/components/component-showcase/examples/chart/donut-center-label";
import { createIsometricBarShape } from "@/components/component-showcase/examples/chart/isometric-bar";

describe("createIsometricBarShape", () => {
	const renderBar = createIsometricBarShape({
		back: { fill: "var(--color-back)", opacity: 0.4 },
		side: { fill: "var(--color-side)" },
		top: { fill: "var(--color-top)" },
		front: { fill: "var(--color-front)" },
	});

	it("draws the back, side, top and front faces, each in its own paint", () => {
		const { container } = render(<svg>{renderBar({ x: 10, y: 20, width: 30, height: 40 })}</svg>);
		const fills = Array.from(container.querySelectorAll("rect, polygon"), (face: Element): string | null => face.getAttribute("fill"));

		expect(fills).toEqual(["var(--color-back)", "var(--color-side)", "var(--color-top)", "var(--color-front)"]);
	});

	it("caps the block's depth on a wide bar", () => {
		const { container } = render(<svg>{renderBar({ x: 0, y: 100, width: 200, height: 50 })}</svg>);
		// The back face sits up and to the right by the depth: 15px at most, not 30% of 200px.
		expect(container.querySelector("rect")?.getAttribute("x")).toBe("15");
	});
});

describe("createDonutCenterLabel", () => {
	const renderLabel = createDonutCenterLabel({ value: "14.2k", caption: "Total Visits", valueClassName: "text-3xl", captionOffsetPx: 24 });

	it("centres the figure and its caption in a pie's view box", () => {
		const { container } = render(<svg>{renderLabel({ viewBox: { cx: 100, cy: 80, innerRadius: 50, outerRadius: 80, startAngle: 0, endAngle: 360, clockWise: false } })}</svg>);

		expect(container.querySelector("text")?.textContent).toBe("14.2kTotal Visits");
		expect(container.querySelectorAll("tspan").item(1).getAttribute("y")).toBe("104");
	});

	it("draws nothing without a polar view box to anchor to", () => {
		const { container } = render(<svg>{renderLabel({ viewBox: { x: 0, y: 0, width: 100, height: 100 } })}</svg>);
		const { container: bare } = render(<svg>{renderLabel({})}</svg>);

		expect(container.querySelector("text")).toBeNull();
		expect(bare.querySelector("text")).toBeNull();
	});
});
