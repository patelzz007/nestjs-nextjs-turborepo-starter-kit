// Charts drawn with react-native-svg, the web kit's recharts charts for a phone: bars (vertical or horizontal,
// rounded, thin, or as 3D blocks), areas and lines (smooth, straight or stepped; stacked; glowing), pies and
// donuts (with a centre and an active slice), radars, and radial bars. A series is filled solid, with a gradient,
// or with a texture (stripes, dots, a crosshatch): texture tells series apart without colour alone.
//
// A phone has no hover: a tap on a category selects it, the chart marks it, and a readout above the plot shows
// its values (the web's tooltip). Every category is its own accessible element that reads its values, and the
// plot itself is an image named by `accessibilityLabel`, so the chart is never colour-only or picture-only.
//
// Colours are the theme's chart tokens (`chart-1` … `chart-5`, plus the destructive and ink tones), read with
// `useCSSVariable`: react-native-svg takes colour values, not classes. Until the stylesheet resolves them the plot
// draws nothing rather than a wrong colour. The geometry (scales, bands, curves, arcs) is `lib/chart`.
//
// **Design (plan F-10):** this file is the public façade. The theme and fills, the shared parts (legend, readout,
// targets, selection) and each chart type live in `internal/chart/`, one file per chart (Single Responsibility); every
// chart composes the shared parts rather than repeating them. Every public name is re-exported here, so no consumer
// import moves.

// In the order the showcase documents them: the shared legend first, then each chart.
export type { ChartColor, ChartFill, ChartGradientTone } from "../internal/chart/chart-theme";
export {
	ChartLegend,
	chartPlotVariants,
	chartRoundPlotVariants,
	chartSwatchVariants,
	chartVariants,
	describeChartDatum,
	type ChartDatum,
	type ChartLegendItem,
	type ChartLegendProps,
	type ChartSeries,
	type ChartSize,
} from "../internal/chart/chart-parts";
export { BarChart, type BarChartProps } from "../internal/chart/bar-chart";
export { AreaChart, type AreaChartProps } from "../internal/chart/area-chart";
export { PieChart, type ChartSliceDatum, type PieChartProps } from "../internal/chart/pie-chart";
export { RadarChart, type ChartAxisDatum, type ChartRadarSeries, type RadarChartProps } from "../internal/chart/radar-chart";
export { RadialBarChart, type RadialBarChartProps } from "../internal/chart/radial-bar-chart";
