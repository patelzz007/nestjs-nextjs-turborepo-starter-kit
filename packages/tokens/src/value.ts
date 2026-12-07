// ============================================
// value.ts — typed constructors for token values
// ============================================
// The data modules (palette.ts, semantic.ts, …) are written with these, so a
// token reads like the CSS it becomes (`oklch(0.5, 0.016, 258)`,
// `paletteColor("neutral", "900")`) while staying typed: a palette step that
// does not exist on its scale is a compile error.

import type {
	ColorKeyword,
	ColorReference,
	ColorTokenName,
	CubicBezier,
	FontReference,
	FontVariable,
	HexColor,
	Length,
	OklchColor,
	PaletteReference,
	PaletteScale,
	PaletteStep,
	SizeName,
	SizeReference,
	StackLevel,
} from "./schema";

/**
 * An `oklch(L C h)` colour, with an optional alpha (`oklch(L C h / a)`).
 *
 * **How to use:** `oklch(0.24, 0.02, 258)`, `oklch(0, 0, 0, 0.1)`.
 * **Where to use:** the token source (palette and themes).
 * **Design:** a value-object factory — the token source reads as data, and the schema validates it.
 */
export function oklch(lightness: number, chroma: number, hue: number, alpha?: number): OklchColor {
	if (alpha === undefined) {
		return { kind: "oklch", lightness, chroma, hue };
	}
	return { kind: "oklch", lightness, chroma, hue, alpha };
}

/**
 * A six-digit lowercase hex colour (`#f1f4f9`).
 *
 * **How to use:** `hex("#f1f4f9")`.
 * **Where to use:** the token source, where a spec gives hex.
 * **Design:** value-object factory (validated by the schema).
 */
export function hex(value: string): HexColor {
	return { kind: "hex", value };
}

/** The `transparent` colour keyword. */
export const TRANSPARENT: ColorKeyword = { kind: "keyword", value: "transparent" };

/**
 * A reference to one palette step — `var(--palette-<scale>-<step>)` on the web.
 *
 * **How to use:** `paletteColor("blue", "500")` (the step is type-checked against the scale).
 * **Where to use:** themes and overrides in the token source.
 * **Design:** a typed reference (generic over the scale), so a missing step fails the type check.
 */
export function paletteColor<TScale extends PaletteScale>(scale: TScale, step: PaletteStep<TScale>): PaletteReference {
	return { kind: "palette", scale, step };
}

/**
 * A colour token aliasing another colour token (`var(--tier-gold)`).
 *
 * **How to use:** `colorToken("primary")`.
 * **Where to use:** the token source; renderers resolving a named token.
 * **Design:** value-object factory for a reference (resolved by `resolve.ts`).
 */
export function colorToken(name: ColorTokenName): ColorReference {
	return { kind: "token", name };
}

/**
 * A size aliasing another size token (`var(--max-width-10xl)`).
 *
 * **How to use:** `sizeToken("max-width-10xl")`.
 * **Where to use:** the layout sizes in the token source.
 * **Design:** value-object factory for a reference.
 */
export function sizeToken(name: SizeName): SizeReference {
	return { kind: "token", name };
}

/**
 * A font family provided at runtime by an app's font loader (`var(--font-sans)`).
 *
 * **How to use:** `fontVariable("font-sans")`.
 * **Where to use:** the typography tokens.
 * **Design:** value-object factory; the app owns loading, the tokens own naming.
 */
export function fontVariable(name: FontVariable): FontReference {
	return { kind: "font", name };
}

/**
 * A length in rem.
 *
 * **How to use:** `rem(1.25)`.
 * **Where to use:** sizes, radii and type in the token source.
 * **Design:** value-object factory.
 */
export function rem(value: number): Length {
	return { kind: "length", value, unit: "rem" };
}

/**
 * A length in px.
 *
 * **How to use:** `px(16)`.
 * **Where to use:** sizes where rem does not fit (the phone's type scale).
 * **Design:** value-object factory.
 */
export function px(value: number): Length {
	return { kind: "length", value, unit: "px" };
}

/**
 * A `z-index` stacking layer.
 *
 * **How to use:** `stackLevel(50)`.
 * **Where to use:** the layout's stack levels.
 * **Design:** value-object factory.
 */
export function stackLevel(value: number): StackLevel {
	return { kind: "stack-level", value };
}

/**
 * A `cubic-bezier(x1, y1, x2, y2)` easing curve.
 *
 * **How to use:** `cubicBezier(0.22, 1, 0.36, 1)`.
 * **Where to use:** the motion tokens.
 * **Design:** value-object factory.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): CubicBezier {
	return { kind: "cubic-bezier", x1, y1, x2, y2 };
}
