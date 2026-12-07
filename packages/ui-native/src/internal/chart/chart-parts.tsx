// The native charts' shared parts: the series and datum shapes, value formatting, the variants, the legend, the
// selected category's readout, the per-category tap targets, the selection hook, category labels and gridlines
// (plan F-10: split from components/chart.tsx).
//
// **Design:** every chart composes these parts instead of drawing its own (composition over inheritance, Don't Repeat
// Yourself); each part is presentational and takes only what it draws (Single Responsibility, Interface Segregation).
// Accessibility lives here once: every category is a button that reads its values, so no chart is colour-only.

import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { Pressable, Text, View, type ViewInstance, type ViewStyle } from "react-native";
import { G, Line } from "react-native-svg";

import { itemAt } from "../../lib/array";
import { cn } from "../../lib/cn";
import type { ChartColor, ChartFill } from "./chart-theme";

/** A series of a cartesian chart (bars, areas, lines). */
export interface ChartSeries {
	/** The key of its values in each datum. */
	readonly key: string;
	readonly label: string;
	readonly color: ChartColor;
	/** Default solid. */
	readonly fill?: ChartFill | undefined;
	/** Draws a 1 pt outline in the series colour around textured bars. */
	readonly outline?: boolean | undefined;
	/** Area charts: `area` (the default) or `line` (a stroke only). */
	readonly kind?: "area" | "line" | undefined;
	/** Area charts: the stroke's weight. Default `regular`. */
	readonly stroke?: "none" | "thin" | "regular" | "bold" | undefined;
	/** Area charts: a dashed stroke. */
	readonly dashed?: boolean | undefined;
}

/** One category (a month): its label, and each series' value by key. */
export interface ChartDatum {
	readonly label: string;
	readonly values: Readonly<Record<string, number>>;
}

/** The label of the datum at `index` (a point drawn from that datum), or `fallback` past the end. */
export function labelAt(data: readonly { readonly label: string }[], index: number, fallback: string): string {
	return itemAt(
		data.map((datum): string => datum.label),
		index,
		fallback,
	);
}

export type ValueFormatter = (value: number) => string;
export type CategoryFormatter = (label: string) => string;

/** A value as plain digits: the default when a chart is given no formatter. */
export function defaultFormat(value: number): string {
	return String(value);
}

/** A category label as it is: the default when a chart is given no category formatter. */
export function identity(label: string): string {
	return label;
}

/** A series' value in a datum; a missing value reads as 0. */
export function valueOf(datum: ChartDatum | undefined, key: string): number {
	return datum?.values[key] ?? 0;
}

/** What a category says to a screen reader: "March: Desktop 400, Mobile 280". */
export function describeChartDatum(datum: ChartDatum, series: readonly ChartSeries[], formatValue: ValueFormatter = defaultFormat): string {
	return `${datum.label}: ${series.map((entry): string => `${entry.label} ${formatValue(valueOf(datum, entry.key))}`).join(", ")}`;
}

/** A stroke's weight in points. */
export const STROKE_WIDTHS = { none: 0, thin: 1, regular: 2, bold: 2.5 };

/** A line's halo: how much wider than the line, and how faint. */
export const GLOW_SPREAD = 4;
export const GLOW_OPACITY = 0.18;
export const POINT_RADIUS = 3.5;

/** Marks of the other categories (or slices) while one is selected. */
export const DIMMED = 0.45;

export const chartVariants = cva("w-full gap-3");

export const chartPlotVariants = cva("w-full", {
	variants: { size: { sm: "h-40", md: "h-56", lg: "h-72" } },
	defaultVariants: { size: "md" },
});

/** The square plot of a round chart (pie, radar, radial bars). */
export const chartRoundPlotVariants = cva("aspect-square w-full self-center", {
	variants: { size: { sm: "max-w-48", md: "max-w-64", lg: "max-w-80" } },
	defaultVariants: { size: "md" },
});

export const chartSwatchVariants = cva("size-2.5 rounded-sm");

export type ChartSize = NonNullable<VariantProps<typeof chartPlotVariants>["size"]>;

/** A legend swatch's colour: the series colour as a class (a view, so classes apply). */
const SWATCH_CLASSES: Readonly<Record<ChartColor, string>> = {
	"chart-1": "bg-chart-1",
	"chart-2": "bg-chart-2",
	"chart-3": "bg-chart-3",
	"chart-4": "bg-chart-4",
	"chart-5": "bg-chart-5",
	destructive: "bg-destructive",
	foreground: "bg-foreground",
	"muted-foreground": "bg-muted-foreground",
};

/** One legend entry. */
export interface ChartLegendItem {
	readonly key: string;
	readonly label: string;
	readonly color: ChartColor;
	/** A value after the label ("58"). */
	readonly value?: string | undefined;
}

export interface ChartLegendProps {
	readonly items: readonly ChartLegendItem[];
	/** Makes each entry a button that selects its series or slice. */
	readonly onItemPress?: ((key: string) => void) | undefined;
	readonly activeKey?: string | null | undefined;
	/** Extra classes for the row, merged last. */
	readonly className?: string | undefined;
	readonly testID?: string | undefined;
}

const SELECTED = { selected: true };
const NOT_SELECTED = { selected: false };

interface LegendEntryProps {
	readonly item: ChartLegendItem;
	readonly onPress: ((key: string) => void) | undefined;
	readonly active: boolean;
}

/** One legend entry: a swatch, the label and its value; a button when the legend selects. */
const LegendEntry = React.memo(function LegendEntry({ item, onPress, active }: LegendEntryProps): React.JSX.Element {
	const handlePress = React.useCallback((): void => {
		onPress?.(item.key);
	}, [item.key, onPress]);
	const body = (
		<>
			<View className={cn(chartSwatchVariants(), SWATCH_CLASSES[item.color])} />
			<Text className={cn("text-caption font-sans", active ? "text-foreground" : "text-muted-foreground")}>{item.label}</Text>
			{item.value === undefined ? null : <Text className="text-caption font-sans-medium text-foreground tabular-nums">{item.value}</Text>}
		</>
	);
	const label = item.value === undefined ? item.label : `${item.label} ${item.value}`;
	if (onPress === undefined) {
		return (
			<View accessible accessibilityLabel={label} className="flex-row items-center gap-1.5">
				{body}
			</View>
		);
	}
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={active ? SELECTED : NOT_SELECTED}
			onPress={handlePress}
			className="min-h-11 flex-row items-center gap-1.5 active:opacity-70">
			{body}
		</Pressable>
	);
});

/** The series a chart shows, by colour: always present for two or more series, so colour is never the only key. */
export const ChartLegend = React.memo(
	React.forwardRef<ViewInstance, ChartLegendProps>(function ChartLegend({ items, onItemPress, activeKey, className, testID }, ref): React.JSX.Element {
		return (
			<View ref={ref} testID={testID} className={cn("flex-row flex-wrap items-center justify-center gap-x-4 gap-y-1", className)}>
				{items.map((item): React.JSX.Element => (
					<LegendEntry key={item.key} item={item} onPress={onItemPress} active={activeKey === item.key} />
				))}
			</View>
		);
	}),
);

/** The legend items of a cartesian chart's series. */
export function legendItemsOf(series: readonly ChartSeries[]): readonly ChartLegendItem[] {
	return series.map((entry): ChartLegendItem => ({ key: entry.key, label: entry.label, color: entry.color }));
}

interface ChartReadoutProps {
	readonly datum: ChartDatum;
	readonly series: readonly ChartSeries[];
	readonly formatValue: ValueFormatter;
}

/** The selected category's values (the web's tooltip): its label, then a swatch, name and value per series. */
export function ChartReadout({ datum, series, formatValue }: ChartReadoutProps): React.JSX.Element {
	return (
		<View accessibilityLiveRegion="polite" className="gap-1 rounded-lg bg-muted/60 px-3 py-2">
			<Text className="text-caption font-sans-medium text-foreground">{datum.label}</Text>
			{series.map((entry): React.JSX.Element => (
				<View key={entry.key} className="flex-row items-center gap-2">
					<View className={cn(chartSwatchVariants(), SWATCH_CLASSES[entry.color])} />
					<Text className="text-caption flex-1 font-sans text-muted-foreground">{entry.label}</Text>
					<Text className="text-caption font-sans-medium text-foreground tabular-nums">{formatValue(valueOf(datum, entry.key))}</Text>
				</View>
			))}
		</View>
	);
}

interface CategoryTargetProps {
	readonly index: number;
	readonly label: string;
	readonly selected: boolean;
	readonly style: ViewStyle;
	readonly onSelect: (index: number) => void;
}

/** A tap target over one category: selects it, and reads its values to a screen reader. */
const CategoryTarget = React.memo(function CategoryTarget({ index, label, selected, style, onSelect }: CategoryTargetProps): React.JSX.Element {
	const handlePress = React.useCallback((): void => {
		onSelect(index);
	}, [index, onSelect]);
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={selected ? SELECTED : NOT_SELECTED}
			onPress={handlePress}
			style={style}
			className="absolute"
		/>
	);
});

const EMPTY_STYLE: ViewStyle = {};

interface CategoryTargetsProps {
	readonly data: readonly ChartDatum[];
	readonly series: readonly ChartSeries[];
	readonly formatValue: ValueFormatter;
	readonly selected: number | null;
	readonly styles: readonly ViewStyle[];
	readonly onSelect: (index: number) => void;
}

/** One tap target per category, each placed by its style and named by its values. */
export function CategoryTargets({ data, series, formatValue, selected, styles, onSelect }: CategoryTargetsProps): React.JSX.Element {
	return (
		<>
			{data.map((datum, index): React.JSX.Element => (
				<CategoryTarget
					key={`${datum.label}-${String(index)}`}
					index={index}
					label={describeChartDatum(datum, series, formatValue)}
					selected={selected === index}
					style={itemAt(styles, index, EMPTY_STYLE)}
					onSelect={onSelect}
				/>
			))}
		</>
	);
}

/** Selection, controlled (`selectedIndex` with `onSelectedIndexChange`) or the chart's own; a second tap clears it. */
export function useSelection(
	selectedIndex: number | null | undefined,
	onChange: ((index: number | null) => void) | undefined,
): readonly [number | null, (index: number) => void] {
	const [own, setOwn] = React.useState<number | null>(null);
	const current = selectedIndex === undefined ? own : selectedIndex;
	const select = React.useCallback(
		(index: number): void => {
			const next = current === index ? null : index;
			setOwn(next);
			onChange?.(next);
		},
		[current, onChange],
	);
	return [current, select];
}

/** The gap left between bands, as a share of each band's slot. */
export const BAND_GAP = 0.2;
/** The space under a plot for its category labels, in points. */
export const AXIS_HEIGHT = 24;
export const GRID_DASH = "3 3";
/** A solid line, where a dashed one would set its dashes. */
export const SOLID: readonly number[] = [];
/** No outline (SVG's "none"). */
export const NO_STROKE = "none";

/** Category labels positioned under (or beside) their bands. */
export function CategoryLabels({ labels, styles }: { readonly labels: readonly string[]; readonly styles: readonly ViewStyle[] }): React.JSX.Element {
	return (
		<View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="absolute inset-0">
			{labels.map((label, index): React.JSX.Element => (
				<Text key={`${label}-${String(index)}`} numberOfLines={1} style={styles.at(index)} className="text-overline absolute text-center font-sans text-muted-foreground">
					{label}
				</Text>
			))}
		</View>
	);
}

/** The props every cartesian chart takes. */
export interface CartesianChartProps {
	readonly data: readonly ChartDatum[];
	readonly series: readonly ChartSeries[];
	/** What the chart shows, for screen readers ("Monthly revenue, 2024"). */
	readonly accessibilityLabel: string;
	readonly size?: ChartSize | undefined;
	/** Horizontal gridlines. Default `solid`. */
	readonly grid?: "solid" | "dashed" | "none" | undefined;
	/** A legend under the plot. Default: shown for two or more series. */
	readonly legend?: boolean | undefined;
	/** The axis label for a category ("January" → "Jan"). */
	readonly formatCategory?: CategoryFormatter | undefined;
	/** A value as the readout and screen readers say it ("$2,400"). */
	readonly formatValue?: ValueFormatter | undefined;
	/** The selected category, controlled: `null` for none. */
	readonly selectedIndex?: number | null | undefined;
	readonly onSelectedIndexChange?: ((index: number | null) => void) | undefined;
	/** Extra classes for the root, merged last. */
	readonly className?: string | undefined;
	readonly testID?: string | undefined;
}

interface GridLinesProps {
	readonly steps: number;
	readonly width: number;
	readonly height: number;
	readonly color: string;
	readonly dashed: boolean;
}

/** Horizontal gridlines at each step of the scale. */
export function GridLines({ steps, width, height, color, dashed }: GridLinesProps): React.JSX.Element {
	return (
		<G>
			{Array.from({ length: steps + 1 }, (_, index): React.JSX.Element => {
				const y = (height * index) / steps;
				return <Line key={`grid-${y.toFixed(1)}`} x1={0} x2={width} y1={y} y2={y} stroke={color} strokeWidth={1} strokeDasharray={dashed ? GRID_DASH : SOLID} />;
			})}
		</G>
	);
}

/** What a round chart's plot says to a screen reader: its name, then each entry's label and value. */
export function describeEntries(accessibilityLabel: string, entries: readonly { readonly label: string; readonly value: number }[], formatValue: ValueFormatter): string {
	return `${accessibilityLabel}: ${entries.map((entry): string => `${entry.label} ${formatValue(entry.value)}`).join(", ")}`;
}
