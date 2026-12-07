// ============================================
// generator/format.ts — token values → CSS text
// ============================================
// One function per value kind, each producing exactly one canonical spelling,
// so the same token data always yields byte-identical CSS (the staleness test
// depends on it).

import type { ColorLiteral, CubicBezier, Length, ShadowLayer, StackLevel } from "../schema";

/**
 * Digits kept after the decimal point. Rounds away binary float noise from
 * arithmetic (0.625 × 2.2 = 1.3750000000000002 → 1.375) while keeping every
 * hand-written token value exactly (the most precise is three decimals).
 */
const FRACTION_DIGITS = 6;

/**
 * A number in its shortest exact spelling: `0.5`, `258`, `-0.15`; never `-0` or float noise.
 *
 * **How to use:** `formatNumber(0.625 * 2.2)` → `"1.375"`.
 * **Where to use:** every formatter below.
 * **Design:** the one canonical number spelling (stable bytes).
 */
export function formatNumber(value: number): string {
	const rounded = Number(value.toFixed(FRACTION_DIGITS));
	return String(rounded === 0 ? 0 : rounded);
}

/**
 * `oklch(L C h)`, `oklch(L C h / a)`, `#rrggbb` or a colour keyword.
 *
 * **How to use:** `formatColorLiteral(oklch(0.5, 0.1, 250))`.
 * **Where to use:** the renderers, for literal colours.
 * **Design:** exhaustive `switch` over the literal kinds.
 */
export function formatColorLiteral(color: ColorLiteral): string {
	switch (color.kind) {
		case "oklch": {
			const channels = [color.lightness, color.chroma, color.hue].map(formatNumber).join(" ");
			return color.alpha === undefined ? `oklch(${channels})` : `oklch(${channels} / ${formatNumber(color.alpha)})`;
		}
		case "hex":
			return color.value;
		case "keyword":
			return color.value;
	}
}

/**
 * `20rem`, `1.5px`, `-0.15rem`.
 *
 * **How to use:** `formatLength(rem(1.25))`.
 * **Where to use:** size declarations.
 * **Design:** canonical spelling via {@link formatNumber}.
 */
export function formatLength(length: Length): string {
	return `${formatNumber(length.value)}${length.unit}`;
}

/**
 * A pixel offset as `box-shadow` writes it: `0` bare, anything else with `px`.
 *
 * **How to use:** `formatPixels(layer.blur)`.
 * **Where to use:** {@link formatShadowLayer}.
 * **Design:** canonical spelling.
 */
export function formatPixels(value: number): string {
	return value === 0 ? "0" : `${formatNumber(value)}px`;
}

/**
 * `cubic-bezier(0.22, 1, 0.36, 1)`.
 *
 * **How to use:** `formatCubicBezier(cubicBezier(0.22, 1, 0.36, 1))`.
 * **Where to use:** easing declarations.
 * **Design:** canonical spelling.
 */
export function formatCubicBezier(curve: CubicBezier): string {
	return `cubic-bezier(${[curve.x1, curve.y1, curve.x2, curve.y2].map(formatNumber).join(", ")})`;
}

/**
 * A `z-index` layer.
 *
 * **How to use:** `formatStackLevel(stackLevel(50))`.
 * **Where to use:** stack-level declarations.
 * **Design:** canonical spelling.
 */
export function formatStackLevel(level: StackLevel): string {
	return formatNumber(level.value);
}

/**
 * `var(--<name>)`.
 *
 * **How to use:** `formatVariableReference("primary")`.
 * **Where to use:** wherever one token refers to another.
 * **Design:** the one spelling of a reference (DRY).
 */
export function formatVariableReference(name: string): string {
	return `var(--${name})`;
}

/**
 * The CSS custom-property name of one palette step (no leading `--`).
 *
 * **How to use:** `paletteVariableName("blue", "500")` → `palette-blue-500`.
 * **Where to use:** palette declarations and references to them.
 * **Design:** the one naming rule for palette variables (DRY between writer and reader).
 */
export function paletteVariableName(scale: string, step: string): string {
	return `palette-${scale}-${step}`;
}

/**
 * One `box-shadow` layer: `[inset] x y blur spread var(--color)`.
 *
 * **How to use:** `layers.map(formatShadowLayer).join(", ")`.
 * **Where to use:** shadow declarations.
 * **Design:** canonical spelling; the colour is always a token reference (themes recolour shadows).
 */
export function formatShadowLayer(layer: ShadowLayer): string {
	const geometry = [layer.offsetX, layer.offsetY, layer.blur, layer.spread].map(formatPixels).join(" ");
	const shadow = `${geometry} ${formatVariableReference(layer.color.name)}`;
	return layer.isInset ? `inset ${shadow}` : shadow;
}
