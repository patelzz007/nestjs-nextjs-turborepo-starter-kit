// The native area and line chart: smooth, straight or stepped lines, stacked or not, filled or a stroke only, with a
// glow, dots and a selected category's guide line (plan F-10: split from components/chart.tsx).
//
// **Design:** `useAreaLayout` owns the geometry (scale, x positions, point lists, label and target places),
// `AreaSeriesMarks` draws one series and `AreaChart` composes them with the shared parts (Single Responsibility,
// composition). The curve and the shapes come from `lib/chart`, so the chart never computes a path itself.

import * as React from "react";
import { View, type ViewInstance, type ViewStyle } from "react-native";
import Svg, { Circle, Defs, G, Line, Path } from "react-native-svg";

import { itemAt } from "../../lib/array";
import { chartAreaPath, chartLinePath, chartPointXs, niceScale, stackedTotals, type ChartCurve, type ChartPoint } from "../../lib/chart";
import { cn } from "../../lib/cn";
import {
	AXIS_HEIGHT,
	CategoryLabels,
	CategoryTargets,
	ChartLegend,
	ChartReadout,
	GLOW_OPACITY,
	GLOW_SPREAD,
	GRID_DASH,
	GridLines,
	POINT_RADIUS,
	SOLID,
	STROKE_WIDTHS,
	chartPlotVariants,
	chartVariants,
	defaultFormat,
	identity,
	labelAt,
	legendItemsOf,
	useSelection,
	valueOf,
	type CartesianChartProps,
	type ChartDatum,
	type ChartSeries,
} from "./chart-parts";
import { MarkFills, SOFT_GRADIENT, fillValue, plotTestId, useChartId, useChartPalette, usePlotSize, type ChartPalette } from "./chart-theme";

export interface AreaChartProps extends CartesianChartProps {
	/** How each line joins its points. Default `natural`. */
	readonly curve?: ChartCurve | undefined;
	/** Stacks the areas, first series at the bottom. */
	readonly stacked?: boolean | undefined;
	/** A dot on every point: `solid`, or `glow` (a soft halo). Default none. */
	readonly dots?: "none" | "solid" | "glow" | undefined;
	/** A soft halo under each line. */
	readonly glow?: boolean | undefined;
}

type AreaDots = NonNullable<AreaChartProps["dots"]>;

const SELECTED_POINT_RADIUS = 5;
/** Room around the plot so the end points and their dots are not clipped, in points. */
const LINE_INSET = 6;
const INSET_SHIFT = `translate(${String(LINE_INSET)},${String(LINE_INSET)})`;

/** Where an area chart's points, labels and targets sit, for the plot's measured size. */
interface AreaLayout {
	readonly plotWidth: number;
	readonly plotHeight: number;
	readonly scale: ReturnType<typeof niceScale>;
	readonly xs: readonly number[];
	/** Each series' top values: its own, or the running totals when stacked. */
	readonly tops: readonly (readonly number[])[];
	readonly pointsOf: (values: readonly number[]) => ChartPoint[];
	readonly baseline: ChartPoint[];
	readonly targetStyles: ViewStyle[];
	readonly labelStyles: ViewStyle[];
}

/** The area chart's geometry: the inset plot, the value scale (over the stacked totals when stacked), one x per category. */
function useAreaLayout(data: readonly ChartDatum[], series: readonly ChartSeries[], stacked: boolean, width: number, height: number): AreaLayout {
	const plotWidth = Math.max(0, width - LINE_INSET * 2);
	const plotHeight = Math.max(0, height - AXIS_HEIGHT - LINE_INSET);
	const columns = series.map((entry): number[] => data.map((datum): number => valueOf(datum, entry.key)));
	const tops = stacked ? stackedTotals(columns) : columns;
	const scale = niceScale(Math.max(0, ...tops.flat()));
	const xs = React.useMemo(() => chartPointXs(data.length, plotWidth), [data.length, plotWidth]);
	const pointsOf = (values: readonly number[]): ChartPoint[] =>
		values.map((value, index): ChartPoint => ({ x: LINE_INSET + itemAt(xs, index, 0), y: LINE_INSET + plotHeight - (value / scale.top) * plotHeight }));
	const slot = data.length > 1 ? plotWidth / (data.length - 1) : plotWidth;
	const targetStyles = React.useMemo((): ViewStyle[] => xs.map((x): ViewStyle => ({ left: LINE_INSET + x - slot / 2, width: slot, top: 0, bottom: 0 })), [slot, xs]);
	const labelStyles = React.useMemo(
		(): ViewStyle[] => xs.map((x): ViewStyle => ({ left: LINE_INSET + x - slot / 2, width: slot, top: LINE_INSET + plotHeight + 4 })),
		[plotHeight, slot, xs],
	);
	return { plotWidth, plotHeight, scale, xs, tops, pointsOf, baseline: pointsOf(data.map((): number => 0)), targetStyles, labelStyles };
}

interface AreaSeriesMarksProps {
	readonly entry: ChartSeries;
	readonly index: number;
	readonly data: readonly ChartDatum[];
	readonly layout: AreaLayout;
	readonly palette: ChartPalette;
	readonly chartId: string;
	readonly curve: ChartCurve;
	readonly stacked: boolean;
	readonly glow: boolean;
	readonly dots: AreaDots;
	readonly selected: number | null;
}

/** One series: its area (down to the series below when stacked), its glow and line, and its dots or selected point. */
function AreaSeriesMarks({ entry, index, data, layout, palette, chartId, curve, stacked, glow, dots, selected }: AreaSeriesMarksProps): React.JSX.Element {
	const color = palette.series[entry.color];
	const top = layout.pointsOf(itemAt(layout.tops, index, []));
	const bottom = stacked && index > 0 ? layout.pointsOf(itemAt(layout.tops, index - 1, [])) : layout.baseline;
	const strokeWidth = STROKE_WIDTHS[entry.stroke ?? "regular"];
	const line = chartLinePath(top, curve);
	return (
		<G>
			{entry.kind === "line" ? null : <Path d={chartAreaPath(top, bottom, curve)} fill={fillValue(entry.fill ?? SOFT_GRADIENT, chartId, entry.key, color)} />}
			{glow && strokeWidth > 0 ? (
				<Path d={line} fill="none" stroke={color} strokeWidth={strokeWidth * GLOW_SPREAD} strokeOpacity={GLOW_OPACITY} strokeLinecap="round" />
			) : null}
			{strokeWidth > 0 ? (
				<Path
					d={line}
					fill="none"
					stroke={color}
					strokeWidth={strokeWidth}
					strokeDasharray={entry.dashed === true ? GRID_DASH : SOLID}
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			) : null}
			{top.map((point, position): React.JSX.Element | null => {
				const isSelected = selected === position;
				if (dots === "none" && !isSelected) {
					return null;
				}
				const radius = isSelected ? SELECTED_POINT_RADIUS : POINT_RADIUS;
				return (
					<G key={labelAt(data, position, `point-${point.x.toFixed(1)}`)}>
						{dots === "glow" ? <Circle cx={point.x} cy={point.y} r={radius * 2} fill={color} opacity={GLOW_OPACITY} /> : null}
						<Circle cx={point.x} cy={point.y} r={radius} fill={color} stroke={palette.surface} strokeWidth={2} />
					</G>
				);
			})}
		</G>
	);
}

/** Areas or lines across the categories; a tap on a category selects it, marks it with a guide line and shows its values. */
export const AreaChart = React.memo(
	React.forwardRef<ViewInstance, AreaChartProps>(function AreaChart(props, ref): React.JSX.Element {
		const {
			data,
			series,
			accessibilityLabel,
			curve = "natural",
			stacked = false,
			dots = "none",
			glow = false,
			size = "md",
			grid = "solid",
			legend,
			formatCategory = identity,
			formatValue = defaultFormat,
			selectedIndex,
			onSelectedIndexChange,
			className,
			testID,
		} = props;
		const palette = useChartPalette();
		const chartId = useChartId();
		const { width, height, onLayout } = usePlotSize();
		const [selected, select] = useSelection(selectedIndex, onSelectedIndexChange);
		const layout = useAreaLayout(data, series, stacked, width, height);
		const { plotWidth, plotHeight, scale } = layout;
		const selectedDatum = selected === null ? undefined : data.at(selected);
		const selectedX = selected === null ? undefined : layout.xs.at(selected);
		return (
			<View ref={ref} testID={testID} className={cn(chartVariants(), className)}>
				{selectedDatum === undefined ? null : <ChartReadout datum={selectedDatum} series={series} formatValue={formatValue} />}
				<View onLayout={onLayout} testID={plotTestId(testID)} className={chartPlotVariants({ size })}>
					<View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} className="absolute inset-0">
						{palette === null || width <= 0 || plotHeight <= 0 ? null : (
							<Svg width={width} height={height}>
								<Defs>
									<MarkFills marks={series} chartId={chartId} palette={palette} />
								</Defs>
								{grid === "none" ? null : (
									<G transform={INSET_SHIFT}>
										<GridLines steps={Math.round(scale.top / scale.step)} width={plotWidth} height={plotHeight} color={palette.grid} dashed={grid === "dashed"} />
									</G>
								)}
								{selectedX === undefined ? null : (
									<Line x1={LINE_INSET + selectedX} x2={LINE_INSET + selectedX} y1={LINE_INSET} y2={LINE_INSET + plotHeight} stroke={palette.grid} strokeWidth={1} />
								)}
								{series.map((entry, index): React.JSX.Element => (
									<AreaSeriesMarks
										key={entry.key}
										entry={entry}
										index={index}
										data={data}
										layout={layout}
										palette={palette}
										chartId={chartId}
										curve={curve}
										stacked={stacked}
										glow={glow}
										dots={dots}
										selected={selected}
									/>
								))}
							</Svg>
						)}
					</View>
					<CategoryLabels labels={data.map((datum): string => formatCategory(datum.label))} styles={layout.labelStyles} />
					<CategoryTargets data={data} series={series} formatValue={formatValue} selected={selected} styles={layout.targetStyles} onSelect={select} />
				</View>
				{(legend ?? series.length > 1) ? <ChartLegend items={legendItemsOf(series)} /> : null}
			</View>
		);
	}),
);
