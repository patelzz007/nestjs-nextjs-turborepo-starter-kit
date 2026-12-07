// The native charts' theme and fills: the series colours and fill kinds, each fill's SVG definition, the theme's chart
// colours resolved from CSS variables, and the per-chart id and measured plot size (plan F-10: split from
// components/chart.tsx).
//
// **Design:** react-native-svg takes colour values, not classes, so `useChartPalette` is the one adapter from the theme's
// CSS variables to colours (Dependency Inversion: every chart reads a `ChartPalette`, never Uniwind). A fill is data
// (`ChartFill`); `FillDefinition` turns it into SVG, so a new texture is one more case here (Open/Closed).

import * as React from "react";
import type { LayoutChangeEvent } from "react-native";
import { Circle, LinearGradient, Path, Pattern, Rect, Stop } from "react-native-svg";
import { useCSSVariable } from "uniwind";
import { z } from "zod";

/** A series' colour: one of the theme's chart tokens, or a tone with a meaning (destructive for "critical"). */
export type ChartColor = "chart-1" | "chart-2" | "chart-3" | "chart-4" | "chart-5" | "destructive" | "foreground" | "muted-foreground";

/** How a gradient fades: from strong to faint down the mark (`fade`, `soft`, `deep`), rising across it, or split in two. */
export type ChartGradientTone = "fade" | "soft" | "deep" | "rising" | "duotone";

/** How a series' marks are filled. */
export type ChartFill =
	| { readonly kind: "solid" }
	| { readonly kind: "gradient"; readonly tone: ChartGradientTone; readonly direction?: "down" | "right" | "diagonal" | undefined }
	| { readonly kind: "stripes" }
	| { readonly kind: "dots" }
	| { readonly kind: "crosshatch" };

/** Each gradient tone's stops: offset (0–1) and opacity. A hard stop repeats an offset. */
const GRADIENT_STOPS: Readonly<Record<ChartGradientTone, readonly (readonly [number, number])[]>> = {
	fade: [
		[0, 0.7],
		[0.5, 0.4],
		[1, 0.2],
	],
	soft: [
		[0.05, 0.5],
		[0.95, 0.05],
	],
	deep: [
		[0, 0.9],
		[1, 0.7],
	],
	rising: [
		[0, 0.5],
		[1, 1],
	],
	duotone: [
		[0.5, 0.4],
		[0.5, 1],
	],
};

/** A texture's tile, in points, and its tint under the marks. */
const TEXTURE_TILE = 6;
const TEXTURE_TINT = 0.1;
const TEXTURE_INK = 0.6;
const TEXTURE_STROKE = 1.5;
const DOT_RADIUS = 1.2;

/** An area's or radar's fill when the series sets none: its colour fading downward. */
export const SOFT_GRADIENT: ChartFill = { kind: "gradient", tone: "soft" };

/** The fill's id inside one chart's `<Defs>`. */
export function fillId(chartId: string, key: string): string {
	return `${chartId}-${key}`;
}

/** What a mark's `fill` takes: the colour itself for a solid fill, else a reference to the fill's definition. */
export function fillValue(fill: ChartFill | undefined, chartId: string, key: string, color: string): string {
	return fill === undefined || fill.kind === "solid" ? color : `url(#${fillId(chartId, key)})`;
}

const GRADIENT_VECTORS = { down: { x2: "0", y2: "1" }, right: { x2: "1", y2: "0" }, diagonal: { x2: "1", y2: "1" } };

/** One series' gradient or texture, for the chart's `<Defs>`; nothing for a solid fill. */
export function FillDefinition({ id, fill, color }: { readonly id: string; readonly fill: ChartFill | undefined; readonly color: string }): React.JSX.Element | null {
	if (fill === undefined || fill.kind === "solid") {
		return null;
	}
	if (fill.kind === "gradient") {
		const vector = GRADIENT_VECTORS[fill.direction ?? "down"];
		return (
			<LinearGradient id={id} x1="0" y1="0" x2={vector.x2} y2={vector.y2}>
				{GRADIENT_STOPS[fill.tone].map(([offset, opacity]): React.JSX.Element => (
					<Stop key={`${String(offset)}-${String(opacity)}`} offset={offset} stopColor={color} stopOpacity={opacity} />
				))}
			</LinearGradient>
		);
	}
	return (
		<Pattern id={id} patternUnits="userSpaceOnUse" width={TEXTURE_TILE} height={TEXTURE_TILE}>
			<Rect width={TEXTURE_TILE} height={TEXTURE_TILE} fill={color} opacity={TEXTURE_TINT} />
			{fill.kind === "dots" ? <Circle cx={TEXTURE_TILE / 2} cy={TEXTURE_TILE / 2} r={DOT_RADIUS} fill={color} opacity={TEXTURE_INK} /> : null}
			{fill.kind === "stripes" ? <Path d={`M0,${String(TEXTURE_TILE)} L${String(TEXTURE_TILE)},0`} stroke={color} strokeWidth={TEXTURE_STROKE} opacity={TEXTURE_INK} /> : null}
			{fill.kind === "crosshatch" ? (
				<Path
					d={`M0,0 L${String(TEXTURE_TILE)},${String(TEXTURE_TILE)} M${String(TEXTURE_TILE)},0 L0,${String(TEXTURE_TILE)}`}
					stroke={color}
					strokeWidth={1}
					opacity={TEXTURE_INK}
				/>
			) : null}
		</Pattern>
	);
}

/** A mark with a fill of its own: a series, a slice, a bar. */
export interface FilledMark {
	readonly key: string;
	readonly color: ChartColor;
	readonly fill?: ChartFill | undefined;
}

/** Every mark's fill definition, for one chart's `<Defs>`. */
export function MarkFills({
	marks,
	chartId,
	palette,
}: {
	readonly marks: readonly FilledMark[];
	readonly chartId: string;
	readonly palette: ChartPalette;
}): React.JSX.Element {
	return (
		<>
			{marks.map((mark): React.JSX.Element => (
				<FillDefinition key={mark.key} id={fillId(chartId, mark.key)} fill={mark.fill} color={palette.series[mark.color]} />
			))}
		</>
	);
}

const ColorSchema = z.string();

/** The theme's chart colours, resolved; `null` until the stylesheet has them. */
export interface ChartPalette {
	readonly series: Readonly<Record<ChartColor, string>>;
	readonly grid: string;
	readonly surface: string;
	readonly track: string;
}

/** The theme's chart colours from its CSS variables; `null` until the stylesheet resolves every one of them. */
export function useChartPalette(): ChartPalette | null {
	const [chart1, chart2, chart3, chart4, chart5, destructive, foreground, mutedForeground, grid, surface, track] = [
		useCSSVariable("--color-chart-1"),
		useCSSVariable("--color-chart-2"),
		useCSSVariable("--color-chart-3"),
		useCSSVariable("--color-chart-4"),
		useCSSVariable("--color-chart-5"),
		useCSSVariable("--color-destructive"),
		useCSSVariable("--color-foreground"),
		useCSSVariable("--color-muted-foreground"),
		useCSSVariable("--color-border"),
		useCSSVariable("--color-background"),
		useCSSVariable("--color-muted"),
	].map((value): string | undefined => ColorSchema.safeParse(value).data);
	if (
		chart1 === undefined ||
		chart2 === undefined ||
		chart3 === undefined ||
		chart4 === undefined ||
		chart5 === undefined ||
		destructive === undefined ||
		foreground === undefined ||
		mutedForeground === undefined ||
		grid === undefined ||
		surface === undefined ||
		track === undefined
	) {
		return null;
	}
	return {
		series: { "chart-1": chart1, "chart-2": chart2, "chart-3": chart3, "chart-4": chart4, "chart-5": chart5, destructive, foreground, "muted-foreground": mutedForeground },
		grid,
		surface,
		track,
	};
}

/** The plot's test id, from the chart's. */
export function plotTestId(testID: string | undefined): string | undefined {
	return testID === undefined ? undefined : `${testID}-plot`;
}

/** One chart's own id for its `<Defs>` (React's ids carry characters SVG references do not take). */
export function useChartId(): string {
	return `chart${React.useId().replace(/[^a-zA-Z0-9]/gu, "")}`;
}

/** The plot's width, measured once it is laid out (a round chart is as tall as it is wide). */
export function useMeasuredWidth(): readonly [number, (event: LayoutChangeEvent) => void] {
	const [width, setWidth] = React.useState(0);
	const handleLayout = React.useCallback((event: LayoutChangeEvent): void => {
		setWidth(event.nativeEvent.layout.width);
	}, []);
	return [width, handleLayout];
}

/** The plot's width and height, measured once it is laid out (a cartesian chart's height comes from its size class). */
export interface PlotSize {
	readonly width: number;
	readonly height: number;
	readonly onLayout: (event: LayoutChangeEvent) => void;
}

/** Measures a cartesian plot's width and height. */
export function usePlotSize(): PlotSize {
	const [width, setWidth] = React.useState(0);
	const [height, setHeight] = React.useState(0);
	// Two states, so a layout that keeps either size leaves that one alone (React bails out of an equal update).
	const onLayout = React.useCallback((event: LayoutChangeEvent): void => {
		setWidth(event.nativeEvent.layout.width);
		setHeight(event.nativeEvent.layout.height);
	}, []);
	return { width, height, onLayout };
}
