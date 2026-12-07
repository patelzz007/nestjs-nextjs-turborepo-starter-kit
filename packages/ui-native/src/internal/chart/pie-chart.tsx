// The native pie and donut chart: slices with a gap between them, a centre in the hole, and an active slice that
// stands out from the ring, chosen by tapping it or its legend entry (plan F-10: split from components/chart.tsx).
//
// **Design:** `useActiveSlice` owns the active slice (controlled or the chart's own), `SliceShape` draws one slice,
// and `PieChart` composes them with the shared legend (Single Responsibility, composition). The arcs come from
// `lib/chart`.

import * as React from "react";
import { View, type ViewInstance } from "react-native";
import Svg, { Defs, Path } from "react-native-svg";

import { arcPath, pieSlices } from "../../lib/chart";
import { cn } from "../../lib/cn";
import {
	ChartLegend,
	DIMMED,
	NO_STROKE,
	chartRoundPlotVariants,
	chartVariants,
	defaultFormat,
	describeEntries,
	type ChartLegendItem,
	type ChartSize,
	type ValueFormatter,
} from "./chart-parts";
import { MarkFills, fillValue, plotTestId, useChartId, useChartPalette, useMeasuredWidth, type ChartColor, type ChartFill } from "./chart-theme";

/** One slice of a pie. */
export interface ChartSliceDatum {
	readonly key: string;
	readonly label: string;
	readonly value: number;
	readonly color: ChartColor;
	readonly fill?: ChartFill | undefined;
}

export interface PieChartProps {
	readonly slices: readonly ChartSliceDatum[];
	readonly accessibilityLabel: string;
	/** The hole: none (a pie), or a donut's `sm` / `md` / `lg` hole. Default `md`. */
	readonly hole?: "none" | "sm" | "md" | "lg" | undefined;
	/** A gap of the background between slices. Default `true`. */
	readonly padded?: boolean | undefined;
	/** In the hole: a total, a share. */
	readonly center?: React.ReactNode | undefined;
	/** A legend under the chart; its entries select slices. Default `true`. */
	readonly legend?: boolean | undefined;
	readonly formatValue?: ValueFormatter | undefined;
	/** The active slice, which stands out from the ring, controlled. */
	readonly activeKey?: string | null | undefined;
	readonly onActiveKeyChange?: ((key: string | null) => void) | undefined;
	readonly size?: ChartSize | undefined;
	readonly className?: string | undefined;
	readonly testID?: string | undefined;
}

const HOLE_RATIOS = { none: 0, sm: 0.45, md: 0.6, lg: 0.72 };
/** The gap between slices, in radians, and its width in points. */
const SLICE_PAD = 0.04;
const SLICE_GAP = 3;
/** How far the active slice reaches past the ring, in points. */
const ACTIVE_GROWTH = 6;

/** The active slice, controlled (`activeKey` with `onActiveKeyChange`) or the chart's own; a second tap clears it. */
function useActiveSlice(activeKey: string | null | undefined, onChange: ((key: string | null) => void) | undefined): readonly [string | null, (key: string) => void] {
	const [own, setOwn] = React.useState<string | null>(null);
	const active = activeKey === undefined ? own : activeKey;
	const toggle = React.useCallback(
		(key: string): void => {
			const next = active === key ? null : key;
			setOwn(next);
			onChange?.(next);
		},
		[active, onChange],
	);
	return [active, toggle];
}

interface SliceShapeProps {
	readonly sliceKey: string;
	readonly d: string;
	readonly fill: string;
	readonly stroke: string;
	readonly dimmed: boolean;
	readonly onPress: (key: string) => void;
	readonly testID: string | undefined;
}

/** A slice's path: a tap makes it the active one. */
const SliceShape = React.memo(function SliceShape({ sliceKey, d, fill, stroke, dimmed, onPress, testID }: SliceShapeProps): React.JSX.Element {
	const handlePress = React.useCallback((): void => {
		onPress(sliceKey);
	}, [onPress, sliceKey]);
	return (
		<Path
			d={d}
			fill={fill}
			stroke={stroke}
			strokeWidth={stroke === NO_STROKE ? 0 : SLICE_GAP}
			opacity={dimmed ? DIMMED : 1}
			onPress={handlePress}
			{...(testID === undefined ? {} : { testID: `${testID}-slice-${sliceKey}` })}
		/>
	);
});

/** A pie or donut; a tap on a slice (or its legend entry) makes it the active one. */
export const PieChart = React.memo(
	React.forwardRef<ViewInstance, PieChartProps>(function PieChart(props, ref): React.JSX.Element {
		const {
			slices,
			accessibilityLabel,
			hole = "md",
			padded = true,
			center,
			legend = true,
			formatValue = defaultFormat,
			activeKey,
			onActiveKeyChange,
			size = "md",
			className,
			testID,
		} = props;
		const palette = useChartPalette();
		const chartId = useChartId();
		const [width, handleLayout] = useMeasuredWidth();
		const [active, toggle] = useActiveSlice(activeKey, onActiveKeyChange);
		const angles = pieSlices(
			slices.map((slice): number => slice.value),
			padded ? SLICE_PAD : 0,
		);
		const outer = width / 2 - ACTIVE_GROWTH;
		const inner = outer * HOLE_RATIOS[hole];
		const items = React.useMemo(
			(): ChartLegendItem[] => slices.map((slice): ChartLegendItem => ({ key: slice.key, label: slice.label, color: slice.color, value: formatValue(slice.value) })),
			[formatValue, slices],
		);
		return (
			<View ref={ref} testID={testID} className={cn(chartVariants(), className)}>
				<View onLayout={handleLayout} testID={plotTestId(testID)} className={chartRoundPlotVariants({ size })}>
					<View accessible accessibilityRole="image" accessibilityLabel={describeEntries(accessibilityLabel, slices, formatValue)} className="absolute inset-0">
						{palette === null || width <= 0 ? null : (
							<Svg width={width} height={width}>
								<Defs>
									<MarkFills marks={slices} chartId={chartId} palette={palette} />
								</Defs>
								{slices.map((slice, index): React.JSX.Element | null => {
									const angle = angles.at(index);
									if (angle === undefined || angle.end <= angle.start) {
										return null;
									}
									const grow = active === slice.key ? ACTIVE_GROWTH : 0;
									return (
										<SliceShape
											key={slice.key}
											sliceKey={slice.key}
											d={arcPath(width / 2, width / 2, inner, outer + grow, angle.start, angle.end)}
											fill={fillValue(slice.fill, chartId, slice.key, palette.series[slice.color])}
											stroke={padded ? palette.surface : NO_STROKE}
											dimmed={active === null ? false : active !== slice.key}
											onPress={toggle}
											testID={testID}
										/>
									);
								})}
							</Svg>
						)}
					</View>
					{center === undefined ? null : (
						<View pointerEvents="none" className="absolute inset-0 items-center justify-center">
							{center}
						</View>
					)}
				</View>
				{legend ? <ChartLegend items={items} onItemPress={toggle} activeKey={active} /> : null}
			</View>
		);
	}),
);
