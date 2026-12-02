// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderSector, type SectorShape } from "@/components/component-showcase/examples/chart/chart-22";

const SLICE: SectorShape = {
	cx: 100,
	cy: 100,
	innerRadius: 60,
	outerRadius: 80,
	startAngle: 0,
	endAngle: 90,
	cornerRadius: undefined,
	fill: undefined,
	stroke: "white",
	strokeWidth: 2,
	isActive: false,
};

function sectorPath(slice: SectorShape): SVGPathElement | null {
	const { container } = render(<svg>{renderSector(slice)}</svg>);
	return container.querySelector("path");
}

describe("chart-22 renderSector", () => {
	it("draws the hovered slice past the ring and paints it with its own fill", () => {
		const resting = sectorPath(SLICE);
		const hovered = sectorPath({ ...SLICE, isActive: true, fill: "var(--color-pro)", cornerRadius: 4 });

		expect(hovered?.getAttribute("d")).not.toBe(resting?.getAttribute("d"));
		expect(hovered?.getAttribute("fill")).toBe("var(--color-pro)");
	});

	it("leaves a slice without a fill on the sector's default paint", () => {
		expect(sectorPath(SLICE)?.getAttribute("fill")).not.toBe("var(--color-pro)");
	});
});
