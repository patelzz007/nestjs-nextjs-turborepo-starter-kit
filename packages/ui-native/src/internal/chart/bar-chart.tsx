// The native bar chart: columns or horizontal bars, rounded, thin (the selected one widening), or 3D blocks, grouped
// per category, with gridlines, category labels, a readout and per-category tap targets (plan F-10: split from
// components/chart.tsx).
//
// **Design:** `useBarLayout` owns the geometry (bands, scale, label and target places), `BarMarks` draws the bars,
// `ThinValue` the thin shape's value, and `BarChart` composes them with the shared parts (Single Responsibility,
// composition). The shapes are data (`shape`), so a new one is a new branch in `barMark`, not a new chart (Open/Closed).

import * as React from "react";
import { Text, View, type ViewInstance, type ViewStyle } from "react-native";
import Svg, { Defs, G, Path, Rect } from "react-native-svg";

import { itemAt } from "../../lib/array";
import { chartBands, chartBarPath, niceScale } from "../../lib/chart";
import { cn } from "../../lib/cn";
import {
	AXIS_HEIGHT,
	BAND_GAP,
	CategoryLabels,
	CategoryTargets,
	ChartLegend,
	ChartReadout,
	DIMMED,
	GridLines,
	NO_STROKE,
	chartPlotVariants,
	chartVariants,
	defaultFormat,
	identity,
	legendItemsOf,
	useSelection,
	valueOf,
	type CartesianChartProps,
	type ChartDatum,
	type ChartSeries,
	type ValueFormatter,
} from "./chart-parts";
import { MarkFills, fillValue, plotTestId, useChartId, useChartPalette, usePlotSize, type ChartPalette } from "./chart-theme";

export interface BarChartProps extends CartesianChartProps {
	/** `vertical` (columns, the default) or `horizontal` (bars, categories down the side). */
	readonly orientation?: "vertical" | "horizontal" | undefined;
	/**
	 * `rounded` (the default); `thin` (narrow bars, the selected one widening with its value); `block` (3D blocks
	 * with shaded faces); `isometric` (3D blocks in one flat colour).
	 */
	readonly shape?: "rounded" | "thin" | "block" | "isometric" | undefined;
	/** The bar end's rounding. Default `md`. */
	readonly radius?: "none" | "sm" | "md" | "lg" | undefined;
}

type BarShape = NonNullable<BarChartProps["shape"]>;
type BarRadius = NonNullable<BarChartProps["radius"]>;

const BAR_RADII = { none: 0, sm: 2, md: 4, lg: 6 };
/** The space between grouped bars of one category, in points. */
const GROUP_GAP = 2;
/** Thin bars: the share of each slot left empty, and when selected. */
const THIN_GAP = 0.75;
const THIN_SELECTED_GAP = 0.35;
/** A 3D block's depth, as a share of its width, and its faces' opacities (side, top). */
const BLOCK_DEPTH = 0.3;
const BLOCK_SIDE_OPACITY = 0.7;
const BLOCK_TOP_OPACITY = 0.85;
/** Room above the tallest bar, for a block's top face or a thin bar's value. */
const BAR_HEADROOM = 16;
/** The width of a horizontal chart's category column, in points (the `w-12` label column). */
const CATEGORY_COLUMN = 48;
const NO_SHIFT = "translate(0,0)";
const CATEGORY_SHIFT = `translate(${String(CATEGORY_COLUMN)},0)`;

interface BlockBarProps {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly fill: string;
	readonly color: string;
	readonly shaded: boolean;
	readonly opacity: number;
}

/** A bar drawn as a 3D block: its front, a sheared top and a sheared side. */
function BlockBar({ x, y, width, height, fill, color, shaded, opacity }: BlockBarProps): React.JSX.Element {
	const depth = width * BLOCK_DEPTH;
	const top = `M${String(x)},${String(y)} L${String(x + depth)},${String(y - depth)} L${String(x + width + depth)},${String(y - depth)} L${String(x + width)},${String(y)} Z`;
	const side = `M${String(x + width)},${String(y)} L${String(x + width + depth)},${String(y - depth)} L${String(x + width + depth)},${String(y + height - depth)} L${String(x + width)},${String(y + height)} Z`;
	return (
		<G opacity={opacity}>
			<Path d={side} fill={color} opacity={shaded ? BLOCK_SIDE_OPACITY * BLOCK_SIDE_OPACITY : BLOCK_SIDE_OPACITY} />
			<Path d={top} fill={color} opacity={BLOCK_TOP_OPACITY} />
			<Rect transform={`translate(${String(x)} ${String(y)})`} width={width} height={height} fill={fill} />
		</G>
	);
}

/** Where a bar chart's bars, labels and targets sit, for the plot's measured size. */
interface BarLayout {
	readonly vertical: boolean;
	readonly plotWidth: number;
	readonly plotHeight: number;
	readonly scale: ReturnType<typeof niceScale>;
	readonly bandLength: number;
	readonly valueLength: number;
	readonly bands: ReturnType<typeof chartBands>;
	readonly targetStyles: ViewStyle[];
	readonly labelStyles: ViewStyle[];
}

/** The bar chart's geometry: the plot inside its axis or label column, the value scale, one band per category. */
function useBarLayout(data: readonly ChartDatum[], series: readonly ChartSeries[], shape: BarShape, vertical: boolean, width: number, height: number): BarLayout {
	const plotWidth = vertical ? width : Math.max(0, width - CATEGORY_COLUMN);
	const plotHeight = vertical ? Math.max(0, height - AXIS_HEIGHT) : height;
	const scale = niceScale(Math.max(0, ...data.flatMap((datum): number[] => series.map((entry): number => valueOf(datum, entry.key)))));
	const bandLength = vertical ? plotWidth : plotHeight;
	const valueLength = (vertical ? plotHeight : plotWidth) - (vertical ? BAR_HEADROOM : 0);
	const bands = React.useMemo(() => chartBands(data.length, bandLength, shape === "thin" ? THIN_GAP : BAND_GAP), [bandLength, data.length, shape]);
	const targetStyles = React.useMemo(
		(): ViewStyle[] =>
			bands.map((band): ViewStyle => (vertical ? { left: band.start, width: band.size, top: 0, bottom: 0 } : { top: band.start, height: band.size, left: 0, right: 0 })),
		[bands, vertical],
	);
	const labelStyles = React.useMemo(
		(): ViewStyle[] =>
			bands.map((band): ViewStyle =>
				vertical ? { left: band.start - band.size, width: band.size * 3, top: plotHeight + 4 } : { left: 0, width: CATEGORY_COLUMN - 8, top: band.center - 8 },
			),
		[bands, plotHeight, vertical],
	);
	return { vertical, plotWidth, plotHeight, scale, bandLength, valueLength, bands, targetStyles, labelStyles };
}

/** How every bar is drawn: the chart's shape, rounding, colours and fills. */
interface BarLook {
	readonly shape: BarShape;
	readonly radius: BarRadius;
	readonly palette: ChartPalette;
	readonly chartId: string;
}

/** One series' bar in one category's slot: a block (vertical block shapes) or a rounded path. */
function barMark(layout: BarLayout, look: BarLook, entry: ChartSeries, length: number, offset: number, thickness: number, opacity: number, key: string): React.JSX.Element {
	const { vertical, plotHeight } = layout;
	const color = look.palette.series[entry.color];
	const fill = fillValue(entry.fill, look.chartId, entry.key, color);
	if (vertical && (look.shape === "block" || look.shape === "isometric")) {
		return (
			<BlockBar
				key={key}
				x={offset}
				y={plotHeight - length}
				width={thickness * (1 - BLOCK_DEPTH)}
				height={length}
				fill={fill}
				color={color}
				shaded={look.shape === "block"}
				opacity={opacity}
			/>
		);
	}
	const path = vertical
		? chartBarPath(offset, plotHeight - length, thickness, length, BAR_RADII[look.radius], "vertical")
		: chartBarPath(0, offset, length, thickness, BAR_RADII[look.radius], "horizontal");
	return <Path key={key} d={path} fill={fill} opacity={opacity} stroke={entry.outline === true ? color : NO_STROKE} strokeWidth={entry.outline === true ? 1 : 0} />;
}

interface BarMarksProps {
	readonly data: readonly ChartDatum[];
	readonly series: readonly ChartSeries[];
	readonly layout: BarLayout;
	readonly look: BarLook;
	readonly selected: number | null;
}

/** Every bar: one group per category, dimmed while another category is selected (a thin selected bar widens). */
function BarMarks({ data, series, layout, look, selected }: BarMarksProps): React.ReactNode {
	const { bands, bandLength, scale, valueLength } = layout;
	// `bands` holds one band per datum, so each datum draws in the band at its own position.
	return data.flatMap((datum, index): React.JSX.Element[] =>
		bands.slice(index, index + 1).flatMap((band): React.JSX.Element[] => {
			const isSelected = selected === index;
			const slot = look.shape === "thin" && isSelected ? itemAt(chartBands(data.length, bandLength, THIN_SELECTED_GAP), index, band) : band;
			const thickness = (slot.size - GROUP_GAP * (series.length - 1)) / series.length;
			const opacity = selected === null || isSelected ? 1 : DIMMED;
			return series.map((entry, position): React.JSX.Element =>
				barMark(
					layout,
					look,
					entry,
					(valueOf(datum, entry.key) / scale.top) * valueLength,
					slot.start + position * (thickness + GROUP_GAP),
					thickness,
					opacity,
					`${String(index)}-${entry.key}`,
				),
			);
		}),
	);
}

interface ThinValueProps {
	readonly shape: BarShape;
	readonly selected: number | null;
	readonly data: readonly ChartDatum[];
	readonly series: readonly ChartSeries[];
	readonly layout: BarLayout;
	readonly formatValue: ValueFormatter;
}

/** A thin chart's selected bar's value, floating just above the bar. */
function ThinValue({ shape, selected, data, series, layout, formatValue }: ThinValueProps): React.JSX.Element | null {
	const { labelStyles, plotHeight, scale, valueLength } = layout;
	const selectedDatum = selected === null ? undefined : data.at(selected);
	const leadKey = itemAt(
		series.map((entry): string => entry.key),
		0,
		"",
	);
	const style = React.useMemo((): ViewStyle | undefined => {
		const base = selected === null ? undefined : labelStyles.at(selected);
		if (shape !== "thin" || base === undefined || selectedDatum === undefined) {
			return undefined;
		}
		return { ...base, top: Math.max(0, plotHeight - (valueOf(selectedDatum, leadKey) / scale.top) * valueLength - BAR_HEADROOM) };
	}, [labelStyles, leadKey, plotHeight, scale.top, selected, selectedDatum, shape, valueLength]);
	if (style === undefined || selectedDatum === undefined) {
		return null;
	}
	return (
		<Text style={style} className="text-overline font-sans-medium absolute text-center text-foreground tabular-nums">
			{formatValue(valueOf(selectedDatum, leadKey))}
		</Text>
	);
}

/** Bars per category and series; a tap on a category selects it and shows its values above the plot. */
export const BarChart = React.memo(
	React.forwardRef<ViewInstance, BarChartProps>(function BarChart(props, ref): React.JSX.Element {
		const {
			data,
			series,
			accessibilityLabel,
			orientation = "vertical",
			shape = "rounded",
			radius = "md",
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
		const layout = useBarLayout(data, series, shape, orientation === "vertical", width, height);
		const { vertical, plotWidth, plotHeight, scale } = layout;
		const selectedDatum = selected === null ? undefined : data.at(selected);
		// One `look` per change of its parts (not a new object each render), so the memoised `BarMarks` can skip; none
		// until the stylesheet resolves the palette.
		const look = React.useMemo((): BarLook | null => (palette === null ? null : { shape, radius, palette, chartId }), [shape, radius, palette, chartId]);
		return (
			<View ref={ref} testID={testID} className={cn(chartVariants(), className)}>
				{selectedDatum === undefined ? null : <ChartReadout datum={selectedDatum} series={series} formatValue={formatValue} />}
				<View onLayout={onLayout} testID={plotTestId(testID)} className={chartPlotVariants({ size })}>
					<View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} className="absolute inset-0">
						{look === null || width <= 0 ? null : (
							<Svg width={width} height={height}>
								<Defs>
									<MarkFills marks={series} chartId={chartId} palette={look.palette} />
								</Defs>
								<G transform={vertical ? NO_SHIFT : CATEGORY_SHIFT}>
									{grid === "none" || !vertical ? null : (
										<GridLines steps={Math.round(scale.top / scale.step)} width={plotWidth} height={plotHeight} color={look.palette.grid} dashed={grid === "dashed"} />
									)}
									{plotWidth <= 0 || plotHeight <= 0 ? null : <BarMarks data={data} series={series} layout={layout} look={look} selected={selected} />}
								</G>
							</Svg>
						)}
					</View>
					<CategoryLabels labels={data.map((datum): string => formatCategory(datum.label))} styles={layout.labelStyles} />
					<ThinValue shape={shape} selected={selected} data={data} series={series} layout={layout} formatValue={formatValue} />
					<View className={cn("absolute top-0 right-0 bottom-0", vertical ? "left-0" : "left-12")}>
						<CategoryTargets data={data} series={series} formatValue={formatValue} selected={selected} styles={layout.targetStyles} onSelect={select} />
					</View>
				</View>
				{(legend ?? series.length > 1) ? <ChartLegend items={legendItemsOf(series)} /> : null}
			</View>
		);
	}),
);
