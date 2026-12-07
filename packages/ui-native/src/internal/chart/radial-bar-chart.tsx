// The native radial bar chart: one ring per bar, the first innermost, each swept round its track in proportion to
// its value, with rounded ends (plan F-10: split from components/chart.tsx).
//
// **Design:** `RadialBar` draws one ring and `RadialBarChart` composes the rings with the shared legend (Single
// Responsibility, composition). The arcs and sweeps come from `lib/chart`.

import * as React from "react";
import { View, type ViewInstance } from "react-native";
import Svg, { Circle, Defs, G, Path } from "react-native-svg";

import { arcPath, polarPoint, radialSweep } from "../../lib/chart";
import { cn } from "../../lib/cn";
import { ChartLegend, chartRoundPlotVariants, chartVariants, defaultFormat, describeEntries, type ChartLegendItem, type ChartSize, type ValueFormatter } from "./chart-parts";
import { MarkFills, fillValue, plotTestId, useChartId, useChartPalette, useMeasuredWidth, type ChartPalette } from "./chart-theme";
import type { ChartSliceDatum } from "./pie-chart";

export interface RadialBarChartProps {
	/** One ring per bar, the first innermost. */
	readonly bars: readonly ChartSliceDatum[];
	readonly accessibilityLabel: string;
	/** The value of a full ring. */
	readonly max: number;
	/** A legend with each bar's value. Default `true`. */
	readonly legend?: boolean | undefined;
	readonly formatValue?: ValueFormatter | undefined;
	readonly size?: ChartSize | undefined;
	readonly className?: string | undefined;
	readonly testID?: string | undefined;
}

/** Where the innermost ring starts, as a share of the radius, and the gap between rings (a share of a ring). */
const RADIAL_HOLE = 0.3;
const RADIAL_GAP = 0.25;

interface RadialBarProps {
	readonly bar: ChartSliceDatum;
	readonly index: number;
	readonly centre: number;
	readonly ring: number;
	readonly thickness: number;
	readonly max: number;
	readonly palette: ChartPalette;
	readonly chartId: string;
}

/** One ring: its track, the swept arc, and round caps at both ends. */
function RadialBar({ bar, index, centre, ring, thickness, max, palette, chartId }: RadialBarProps): React.JSX.Element {
	const inner = centre * RADIAL_HOLE + ring * index;
	const outer = inner + thickness;
	const middle = (inner + outer) / 2;
	const sweep = radialSweep(bar.value, max);
	const end = polarPoint(centre, centre, middle, sweep);
	const start = polarPoint(centre, centre, middle, 0);
	const color = palette.series[bar.color];
	return (
		<G>
			<Circle cx={centre} cy={centre} r={middle} fill="none" stroke={palette.track} strokeWidth={thickness} />
			<Path d={arcPath(centre, centre, inner, outer, 0, sweep)} fill={fillValue(bar.fill, chartId, bar.key, color)} />
			<Circle cx={start.x} cy={start.y} r={thickness / 2} fill={color} />
			<Circle cx={end.x} cy={end.y} r={thickness / 2} fill={color} />
		</G>
	);
}

/** Concentric bars, each a share of `max`, with a legend of their values. */
export const RadialBarChart = React.memo(
	React.forwardRef<ViewInstance, RadialBarChartProps>(function RadialBarChart(
		{ bars, accessibilityLabel, max, legend = true, formatValue = defaultFormat, size = "md", className, testID },
		ref,
	): React.JSX.Element {
		const palette = useChartPalette();
		const chartId = useChartId();
		const [width, handleLayout] = useMeasuredWidth();
		const centre = width / 2;
		const ring = (centre * (1 - RADIAL_HOLE)) / Math.max(bars.length, 1);
		const thickness = ring * (1 - RADIAL_GAP);
		const items = React.useMemo(
			(): ChartLegendItem[] => bars.map((bar): ChartLegendItem => ({ key: bar.key, label: bar.label, color: bar.color, value: formatValue(bar.value) })),
			[bars, formatValue],
		);
		return (
			<View ref={ref} testID={testID} className={cn(chartVariants(), className)}>
				<View onLayout={handleLayout} testID={plotTestId(testID)} className={chartRoundPlotVariants({ size })}>
					<View accessible accessibilityRole="image" accessibilityLabel={describeEntries(accessibilityLabel, bars, formatValue)} className="absolute inset-0">
						{palette === null || width <= 0 ? null : (
							<Svg width={width} height={width}>
								<Defs>
									<MarkFills marks={bars} chartId={chartId} palette={palette} />
								</Defs>
								{bars.map((bar, index): React.JSX.Element => (
									<RadialBar key={bar.key} bar={bar} index={index} centre={centre} ring={ring} thickness={thickness} max={max} palette={palette} chartId={chartId} />
								))}
							</Svg>
						)}
					</View>
				</View>
				{legend ? <ChartLegend items={items} /> : null}
			</View>
		);
	}),
);
