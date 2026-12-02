// @vitest-environment jsdom
// The time-series chart's recharts renderers, driven directly (jsdom cannot hover a recharts plot). A marker for a point
// recharts could not place draws an empty group. The tick formatter names a bucket by its start and leaves anything
// else blank. The tooltip stays empty while inactive or off a bucket, and keys its rows by the chart's mark. With
// motion allowed the marks tween in, and a long series drops its point markers.
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import {
	createTimeSeriesTickFormatter,
	createTimeSeriesTooltipRenderer,
	markerRenderer,
	TimeSeriesChart,
	type TimeSeriesDefinition,
	type TimeSeriesKind,
	type TimeSeriesPoint,
} from "../time-series-chart";

type Key = "claims";

const DAY_MS = 86_400_000;
const START = Date.UTC(2026, 9, 1);
const MARKER_RADIUS = 3;
const POINT_X = 10;
const POINT_Y = 20;
/** More buckets than the chart marks point by point. */
const LONG_SERIES_LENGTH = 41;
const SERIES: readonly TimeSeriesDefinition<Key>[] = [{ key: "claims", label: "Claims", color: "chart-1" }];
const POINT: TimeSeriesPoint<Key> = { start: START, end: START + DAY_MS, isPartial: true, values: { claims: 12 } };
const POINT_BY_START: ReadonlyMap<number, TimeSeriesPoint<Key>> = new Map([[START, POINT]]);

function format(value: number): string {
	return `#${String(value)}`;
}
function formatPoint(point: TimeSeriesPoint<Key>): string {
	return `bucket-${String(point.start)}`;
}

function stubReducedMotion(matches: boolean): void {
	vi.stubGlobal("matchMedia", (query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
		matches,
		media: query,
		addEventListener: (): void => undefined,
		removeEventListener: (): void => undefined,
	}));
}

function tooltipFor(kind: TimeSeriesKind): ReturnType<typeof createTimeSeriesTooltipRenderer<Key>> {
	return createTimeSeriesTooltipRenderer<Key>({
		pointByStart: POINT_BY_START,
		series: SERIES,
		kind,
		formatValue: format,
		formatBucketLabel: formatPoint,
		partialLabel: "Partial",
		scope: "test",
	});
}

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("time-series renderers", () => {
	it("draws an empty group for a point recharts could not place, and the marker for one it could", (): void => {
		const marker = markerRenderer("circle", "red", MARKER_RADIUS);
		const { container } = render(
			<svg>
				{marker({})}
				{marker({ cx: POINT_X, cy: POINT_Y })}
			</svg>,
		);

		const groups = container.querySelectorAll("svg > g");
		expect(groups).toHaveLength(2);
		expect(groups.item(0).childElementCount).toBe(0);
		expect(groups.item(1).childElementCount).toBeGreaterThan(0);
	});

	it("names a bucket by its start on the axis, and leaves anything else blank", (): void => {
		const formatTick = createTimeSeriesTickFormatter(POINT_BY_START, formatPoint);

		expect(formatTick(START)).toBe(`bucket-${String(START)}`);
		expect(formatTick(String(START))).toBe(`bucket-${String(START)}`);
		expect(formatTick(START + DAY_MS)).toBe("");
		expect(formatTick("not a start")).toBe("");
	});

	it("stays empty while inactive or off a bucket", (): void => {
		const renderTooltip = tooltipFor("line");

		expect(renderTooltip({ active: false, label: START })).toBeNull();
		expect(renderTooltip({ active: true })).toBeNull();
		expect(renderTooltip({ active: true, label: START + DAY_MS })).toBeNull();
	});

	it.each<TimeSeriesKind>(["line", "bar"])("reads every series at the hovered bucket on a %s chart", (kind): void => {
		render(<>{tooltipFor(kind)({ active: true, label: START })}</>);

		expect(screen.getByText(`bucket-${String(START)}`)).toBeTruthy();
		expect(screen.getByText("#12")).toBeTruthy();
		expect(screen.getByText("(Partial)")).toBeTruthy();
	});

	it("tweens the marks in when motion is allowed, and drops point markers on a long series", (): void => {
		stubReducedMotion(false);
		const points = Array.from({ length: LONG_SERIES_LENGTH }, (_, index): TimeSeriesPoint<Key> => ({ ...POINT, start: START + index * DAY_MS, isPartial: false }));
		render(
			<TimeSeriesChart
				title="Claims"
				points={points}
				series={SERIES}
				kind="line"
				formatValue={format}
				formatAxisValue={format}
				formatBucketTick={formatPoint}
				formatBucketLabel={formatPoint}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		expect(document.querySelector("figure")).not.toBeNull();
		expect(document.querySelectorAll(".recharts-line-dots")).toHaveLength(0);
	});
});
