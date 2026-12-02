// @vitest-environment jsdom
// The time-series chart's plot kinds. An area chart draws one filled area per series, dashed where the series' slot
// is dashed. A multi-series line names each line at its end, cutting a long name short with an ellipsis.
import { cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { TimeSeriesChart, type TimeSeriesDefinition, type TimeSeriesKind, type TimeSeriesPoint } from "../time-series-chart";

type Key = "claims" | "redemptions";

const DAY_MS = 86_400_000;
const START = Date.UTC(2026, 9, 1);
const LONG_NAME = "Redemptions across every outlet";
const SERIES: readonly TimeSeriesDefinition<Key>[] = [
	{ key: "claims", label: "Claims", color: "chart-1" },
	{ key: "redemptions", label: LONG_NAME, color: "chart-2" },
];
const POINTS: readonly TimeSeriesPoint<Key>[] = [
	{ start: START, end: START + DAY_MS, isPartial: false, values: { claims: 12, redemptions: 8 } },
	{ start: START + DAY_MS, end: START + 2 * DAY_MS, isPartial: false, values: { claims: 3, redemptions: 5 } },
];

function format(value: number): string {
	return String(value);
}
function formatPoint(point: TimeSeriesPoint<Key>): string {
	return `bucket-${String(point.start)}`;
}

function renderChart(kind: TimeSeriesKind): void {
	render(
		<TimeSeriesChart
			title="Claims"
			points={POINTS}
			series={SERIES}
			kind={kind}
			formatValue={format}
			formatAxisValue={format}
			formatBucketTick={formatPoint}
			formatBucketLabel={formatPoint}
		/>,
		{ wrapper: UiKitTestProviders },
	);
}

beforeEach((): void => {
	vi.stubGlobal("matchMedia", (query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
		matches: true,
		media: query,
		addEventListener: (): void => undefined,
		removeEventListener: (): void => undefined,
	}));
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("TimeSeriesChart plots", () => {
	it("draws a filled area per series, dashed for a dashed slot", (): void => {
		renderChart("area");
		const areas = document.querySelectorAll(".recharts-area-curve");
		expect(areas).toHaveLength(SERIES.length);
		expect(Array.from(areas).some((area: Element): boolean => area.getAttribute("stroke-dasharray") !== null)).toBe(true);
	});

	it("names each line at its end, cutting a long name short", (): void => {
		renderChart("line");
		const labels = Array.from(document.querySelectorAll("text")).map((text: Element): string => text.textContent);
		expect(labels).toContain("Claims");
		expect(labels.some((label: string): boolean => label.endsWith("…") && LONG_NAME.startsWith(label.slice(0, -1)))).toBe(true);
	});
});
