// ============================================
// resolve.ts — follow token references down to a literal colour
// ============================================
// The web keeps references as `var(--…)` (the browser resolves them); the
// mobile output and JavaScript consumers (charts, native APIs) need the final
// colour of a token in a given theme. `invert` → `foreground` → neutral-900 in
// light resolves to `oklch(0.24 0.02 258)`.

import { formatColorLiteral, paletteVariableName } from "./generator/format";
import type { ColorLiteral, ColorTokenName, ColorValue, Palette, PrimitiveColor, SharedColors, ThemeName, Themes } from "./schema";

/** The parts of the token source colour resolution reads. */
export interface ColorSource {
	readonly palette: Palette;
	readonly themes: Themes;
	readonly sharedColors: SharedColors;
}

/**
 * A token reference names no colour token in the theme being resolved.
 *
 * **How to use:** thrown by {@link resolveColorValue}; define the token or fix the reference.
 * **Where to use:** colour resolution (generator, JavaScript consumers).
 * **Design:** a named error carrying the token name.
 */
export class UnknownColorTokenError extends Error {
	/**
	 * @param tokenName the missing token (without `--`).
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message spells it as CSS would.
	 */
	public constructor(public readonly tokenName: string) {
		super(`No colour token named "--${tokenName}"`);
		this.name = "UnknownColorTokenError";
	}
}

/**
 * A palette reference names a step the palette does not have.
 *
 * **How to use:** thrown by {@link resolveColorValue}; use an existing step.
 * **Where to use:** colour resolution.
 * **Design:** a named error carrying the variable name.
 */
export class UnknownPaletteStepError extends Error {
	/**
	 * @param variableName the missing step's variable (`palette-<scale>-<step>`).
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message spells it as CSS would.
	 */
	public constructor(public readonly variableName: string) {
		super(`No palette step "--${variableName}"`);
		this.name = "UnknownPaletteStepError";
	}
}

/**
 * Tokens reference each other in a loop (`a → b → a`), so no colour can be resolved.
 *
 * **How to use:** thrown by {@link resolveColorValue}; break the cycle in the token source.
 * **Where to use:** colour resolution.
 * **Design:** a named error carrying the whole chain (the cycle is visible in the message).
 */
export class ColorReferenceCycleError extends Error {
	/**
	 * @param chain the references followed, ending with the repeated one.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message draws the chain with arrows.
	 */
	public constructor(public readonly chain: readonly string[]) {
		super(`Colour tokens reference each other in a cycle: ${chain.map((name) => `--${name}`).join(" → ")}`);
		this.name = "ColorReferenceCycleError";
	}
}

/** Name → value maps the resolver walks: palette steps by variable name (`palette-neutral-50`), colour tokens by name. */
export interface ColorLookups {
	readonly palette: ReadonlyMap<string, PrimitiveColor>;
	readonly colors: ReadonlyMap<string, ColorValue>;
}

/**
 * The lookups for one theme: every palette step, plus the theme's roles and the shared colours (theme roles win).
 *
 * **How to use:** `resolveColorValue(value, createColorLookups(TOKENS, "dark"))`.
 * **Where to use:** before resolving several values of one theme (build once, reuse).
 * **Design:** precomputed maps (no repeated scans); ISP — needs only the `ColorSource` parts.
 */
export function createColorLookups(source: ColorSource, theme: ThemeName): ColorLookups {
	const scales: readonly [string, Readonly<Record<string, PrimitiveColor>>][] = Object.entries(source.palette);
	return {
		palette: new Map(scales.flatMap(([scale, steps]) => Object.entries(steps).map(([step, color]): [string, PrimitiveColor] => [paletteVariableName(scale, step), color]))),
		colors: new Map([...Object.entries(source.sharedColors), ...Object.entries(source.themes[theme])]),
	};
}

/**
 * Follows `value` to a literal, remembering the token chain so a cycle is reported instead of recursing forever.
 *
 * **Design:** recursive resolution with cycle detection; exhaustive over the value kinds.
 */
function resolveWithin(value: ColorValue, lookups: ColorLookups, chain: readonly string[]): ColorLiteral {
	switch (value.kind) {
		case "oklch":
		case "hex":
		case "keyword":
			return value;
		case "palette": {
			const variableName = paletteVariableName(value.scale, value.step);
			const color = lookups.palette.get(variableName);
			if (color === undefined) {
				throw new UnknownPaletteStepError(variableName);
			}
			return color;
		}
		case "token": {
			if (chain.includes(value.name)) {
				throw new ColorReferenceCycleError([...chain, value.name]);
			}
			const referenced = lookups.colors.get(value.name);
			if (referenced === undefined) {
				throw new UnknownColorTokenError(value.name);
			}
			return resolveWithin(referenced, lookups, [...chain, value.name]);
		}
	}
}

/**
 * The literal colour a value ends at, every palette and token reference followed. Throws for an unknown token, an
 * unknown palette step, or a cycle.
 *
 * **How to use:** `resolveColorValue(colorToken("primary"), lookups)`.
 * **Where to use:** the mobile and icon renderers; JavaScript consumers that need a final colour.
 * **Design:** the public entry of the resolver (starts an empty chain).
 */
export function resolveColorValue(value: ColorValue, lookups: ColorLookups): ColorLiteral {
	return resolveWithin(value, lookups, []);
}

/**
 * The literal colour (`oklch(…)`, `#…`, `transparent`) a colour token has in a theme, as CSS text.
 *
 * **How to use:** `resolveColorToken(TOKENS, "light", "primary")`.
 * **Where to use:** charts and native APIs that take a colour string, one token at a time.
 * **Design:** a convenience Facade over lookups + resolution + formatting.
 */
export function resolveColorToken(source: ColorSource, theme: ThemeName, name: ColorTokenName): string {
	return formatColorLiteral(resolveColorValue({ kind: "token", name }, createColorLookups(source, theme)));
}
