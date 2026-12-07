// The native radar chart: one shape over a ring-and-spoke grid, with an optional glow and corner dots, and its axis
// labels around it (plan F-10: split from components/chart.tsx).
//
// **Design:** `radarGeometryOf` is the pure geometry (corners, spokes, rings, label places), `RadarGrid` and
// `RadarShape` draw it, and `RadarChart` composes them (Single Responsibility, composition). The points come from
// `lib/chart`.

import * as React from "react";
import { View, type ViewInstance, type ViewStyle } from "react-native";
import Svg, { Circle, Defs, Line, Path } from "react-native-svg";

import { niceScale, polygonPath, radarPoints, type ChartPoint } from "../../lib/chart";
import { cn } from "../../lib/cn";
import {
	CategoryLabels,
	GLOW_OPACITY,
	GLOW_SPREAD,
	GRID_DASH,
	POINT_RADIUS,
	STROKE_WIDTHS,
	chartRoundPlotVariants,
	chartVariants,
	defaultFormat,
	describeEntries,
	labelAt,
	type ChartSeries,
	type ChartSize,
	type ValueFormatter,
} from "./chart-parts";
import { FillDefinition, SOFT_GRADIENT, fillId, fillValue, plotTestId, useChartId, useChartPalette, useMeasuredWidth, type ChartPalette } from "./chart-theme";

/** A radar's one shape: its name, colour, fill and stroke. */
export type ChartRadarSeries = Omit<ChartSeries, "key" | "kind" | "outline" | "dashed">;

/** One axis of a radar, and its value. */
export interface ChartAxisDatum {
	readonly label: string;
	readonly value: number;
}

export interface RadarChartProps {
	readonly data: readonly ChartAxisDatum[];
	/** The shape's name, colour and fill (default a soft gradient). */
	readonly series: ChartRadarSeries;
	readonly accessibilityLabel: string;
	/** The scale's top. Default: the largest value, rounded up. */
	readonly max?: number | undefined;
	/** A dot on each corner: `solid`, `hollow`, or none. Default `solid`. */
	readonly dots?: "none" | "solid" | "hollow" | undefined;
	/** A soft halo around the outline. */
	readonly glow?: boolean | undefined;
	readonly formatValue?: ValueFormatter | undefined;
	readonly size?: ChartSize | undefined;
	readonly className?: string | undefined;
	readonly testID?: string | undefined;
}

/** The rings of a radar's grid. */
const RADAR_RINGS = 4;
/** Room around a radar for its axis labels, in points; a label's box (the `w-20` class) and its line height. */
const RADAR_MARGIN = 28;
const AXIS_LABEL_WIDTH = 80;
const AXIS_LABEL_HEIGHT = 16;
const RADAR_KEY = "radar";

/** A radar's geometry for its measured width: centre, radius, the shape's corners, the full spokes, each ring and the label places. */
interface RadarGeometry {
	readonly centre: number;
	readonly corners: readonly ChartPoint[];
	readonly spokes: readonly ChartPoint[];
	readonly rings: readonly (readonly ChartPoint[])[];
	readonly labelStyles: ViewStyle[];
}

/** Lays a radar out in a square `width` wide: each axis at its angle, each value along its axis on a scale to `top`. */
export function radarGeometryOf(data: readonly ChartAxisDatum[], width: number, top: number): RadarGeometry {
	const centre = width / 2;
	const radius = Math.max(0, centre - RADAR_MARGIN);
	const full = data.map((): number => top);
	const corners = radarPoints(
		centre,
		centre,
		radius,
		data.map((datum): number => datum.value),
		top,
	);
	const rings = Array.from({ length: RADAR_RINGS }, (_, ring): readonly ChartPoint[] => radarPoints(centre, centre, (radius * (ring + 1)) / RADAR_RINGS, full, top));
	const labelStyles = radarPoints(centre, centre, radius + RADAR_MARGIN / 2, full, top).map((point): ViewStyle => ({
		left: point.x - AXIS_LABEL_WIDTH / 2,
		top: point.y - AXIS_LABEL_HEIGHT / 2,
		width: AXIS_LABEL_WIDTH,
	}));
	return { centre, corners, spokes: radarPoints(centre, centre, radius, full, top), rings, labelStyles };
}

/** The radar's grid: dashed rings, and a dashed spoke to each axis. */
function RadarGrid({
	geometry,
	data,
	palette,
}: {
	readonly geometry: RadarGeometry;
	readonly data: readonly ChartAxisDatum[];
	readonly palette: ChartPalette;
}): React.JSX.Element {
	const { centre } = geometry;
	return (
		<>
			{geometry.rings.map((ring, index): React.JSX.Element => (
				<Path key={`ring-${String(index)}`} d={polygonPath(ring)} fill="none" stroke={palette.grid} strokeWidth={1} strokeDasharray={GRID_DASH} />
			))}
			{geometry.spokes.map((point, index): React.JSX.Element => (
				<Line
					key={labelAt(data, index, `spoke-${point.x.toFixed(1)}`)}
					x1={centre}
					y1={centre}
					x2={point.x}
					y2={point.y}
					stroke={palette.grid}
					strokeWidth={1}
					strokeDasharray={GRID_DASH}
				/>
			))}
		</>
	);
}

interface RadarShapeProps {
	readonly geometry: RadarGeometry;
	readonly data: readonly ChartAxisDatum[];
	readonly series: ChartRadarSeries;
	readonly palette: ChartPalette;
	readonly chartId: string;
	readonly dots: NonNullable<RadarChartProps["dots"]>;
	readonly glow: boolean;
}

/** The shape: an optional glow, the filled outline, and a dot on each corner. */
function RadarShape({ geometry, data, series, palette, chartId, dots, glow }: RadarShapeProps): React.JSX.Element {
	const color = palette.series[series.color];
	const strokeWidth = STROKE_WIDTHS[series.stroke ?? "regular"];
	const outline = polygonPath(geometry.corners);
	return (
		<>
			{glow ? <Path d={outline} fill="none" stroke={color} strokeWidth={strokeWidth * GLOW_SPREAD} strokeOpacity={GLOW_OPACITY} strokeLinejoin="round" /> : null}
			<Path d={outline} fill={fillValue(series.fill ?? SOFT_GRADIENT, chartId, RADAR_KEY, color)} stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
			{dots === "none"
				? null
				: geometry.corners.map((point, index): React.JSX.Element => (
						<Circle
							key={labelAt(data, index, `corner-${point.x.toFixed(1)}`)}
							cx={point.x}
							cy={point.y}
							r={POINT_RADIUS}
							fill={dots === "hollow" ? palette.surface : color}
							stroke={color}
							strokeWidth={dots === "hollow" ? 2 : 0}
						/>
					))}
		</>
	);
}

/** One shape across several axes, on a ring grid, with the axis names around it. */
export const RadarChart = React.memo(
	React.forwardRef<ViewInstance, RadarChartProps>(function RadarChart(
		{ data, series, accessibilityLabel, max, dots = "solid", glow = false, formatValue = defaultFormat, size = "md", className, testID },
		ref,
	): React.JSX.Element {
		const palette = useChartPalette();
		const chartId = useChartId();
		const [width, handleLayout] = useMeasuredWidth();
		const top = max ?? niceScale(Math.max(0, ...data.map((datum): number => datum.value))).top;
		const geometry = radarGeometryOf(data, width, top);
		return (
			<View ref={ref} testID={testID} className={cn(chartVariants(), className)}>
				<View onLayout={handleLayout} testID={plotTestId(testID)} className={chartRoundPlotVariants({ size })}>
					<View accessible accessibilityRole="image" accessibilityLabel={describeEntries(accessibilityLabel, data, formatValue)} className="absolute inset-0">
						{palette === null || width <= 0 ? null : (
							<Svg width={width} height={width}>
								<Defs>
									<FillDefinition id={fillId(chartId, RADAR_KEY)} fill={series.fill ?? SOFT_GRADIENT} color={palette.series[series.color]} />
								</Defs>
								<RadarGrid geometry={geometry} data={data} palette={palette} />
								<RadarShape geometry={geometry} data={data} series={series} palette={palette} chartId={chartId} dots={dots} glow={glow} />
							</Svg>
						)}
					</View>
					<CategoryLabels labels={data.map((datum): string => datum.label)} styles={geometry.labelStyles} />
				</View>
			</View>
		);
	}),
);
