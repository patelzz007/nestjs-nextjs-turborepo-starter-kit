// ============================================
// generator/render-web.ts — generated/web.css
// ============================================
// What packages/ui's globals.css imports:
//   :root          palette primitives, theme-independent tokens, the light theme
//   .dark / .nord  the dark and Nord themes (every themed role, nothing else)
//   .dark .admin-app  the admin panel's own re-maps (ADMIN_THEME_OVERRIDES: graphite dark)
//   @theme inline  the Tailwind mapping that turns tokens into utilities
// References stay `var(--…)` so the browser resolves them per element, exactly
// as the hand-written CSS this replaced did.

import type { Shadow, ThemeName, TokenSource } from "../schema";
import {
	EasingNameSchema,
	FontRoleSchema,
	RadiusNameSchema,
	RadiusStepSchema,
	SharedColorNameSchema,
	SizeNameSchema,
	StackLevelNameSchema,
	TextSizeNameSchema,
	ThemeNameSchema,
	ThemeRoleSchema,
} from "../schema";
import { BASE_RADIUS, formatWebColor, formatWebSize, generatedNotice, paletteDeclarations } from "./common";
import type { CssDeclaration, CssRule } from "./css";
import { declaration, printStylesheet, rule } from "./css";
import { formatCubicBezier, formatLength, formatNumber, formatShadowLayer, formatStackLevel, formatVariableReference } from "./format";
import { assertThemeParity } from "./parity";

/** Where each theme's values live on the web. The light theme shares `:root` with every theme-independent token. */
const WEB_THEME_SELECTORS: Readonly<Record<ThemeName, string>> = {
	light: ":root",
	dark: ".dark",
	nord: ".nord",
};

/** The selector of the theme that is in effect when no theme class is set. */
const DEFAULT_THEME_SELECTOR = ":root";

/** The admin panel's body class: its own theme layer applies inside it only (ADMIN_THEME_OVERRIDES). */
const ADMIN_APP_SELECTOR = ".admin-app";

/**
 * Where an app's re-maps for `theme` apply: light only while no theme class is set, the others under their class.
 *
 * **Design:** pure selector builder (SRP).
 */
function appThemeSelector(theme: ThemeName, appSelector: string): string {
	const themeSelector = WEB_THEME_SELECTORS[theme];
	return themeSelector === DEFAULT_THEME_SELECTOR ? `:root:not(.dark):not(.nord) ${appSelector}` : `${themeSelector} ${appSelector}`;
}

/**
 * The admin panel's own theme rules, in theme order (none for a theme it doesn't re-map).
 *
 * **Design:** an app's overrides are data (`adminThemeOverrides`), so another app's layer is new data, not code (OCP).
 */
function adminThemeRules(source: TokenSource): readonly CssRule[] {
	return ThemeNameSchema.options.flatMap((theme): readonly CssRule[] => {
		const overrides = source.adminThemeOverrides[theme];
		if (overrides === undefined) {
			return [];
		}
		const declarations = ThemeRoleSchema.options.flatMap((role): readonly CssDeclaration[] => {
			const value = overrides[role];
			return value === undefined ? [] : [declaration(role, formatWebColor(value))];
		});
		return [rule(appThemeSelector(theme, ADMIN_APP_SELECTOR), declarations)];
	});
}

/**
 * Every role of `theme` as a declaration, in role order.
 *
 * **Design:** pure mapper; the role list comes from the schema, so a new role is declared everywhere at once.
 */
function themeDeclarations(source: TokenSource, theme: ThemeName): readonly CssDeclaration[] {
	const values = source.themes[theme];
	return ThemeRoleSchema.options.map((role) => declaration(role, formatWebColor(values[role])));
}

/**
 * Tokens that are the same in every theme — written once, in `:root`.
 *
 * **Design:** pure mapper (stack levels, sizes, fonts, text sizes, easings, shared colours, radii).
 */
function themeIndependentDeclarations(source: TokenSource): readonly CssDeclaration[] {
	const { layout, typography, motion, sharedColors, radius } = source;
	return [
		...StackLevelNameSchema.options.map((name) => declaration(name, formatStackLevel(layout.stackLevels[name]))),
		...SizeNameSchema.options.map((name) => declaration(name, formatWebSize(layout.sizes[name]))),
		...FontRoleSchema.options.map((name) => declaration(name, formatVariableReference(typography.fonts[name].name))),
		...TextSizeNameSchema.options.map((name) => declaration(name, formatLength(typography.sizes[name]))),
		...EasingNameSchema.options.map((name) => declaration(name, formatCubicBezier(motion[name]))),
		...SharedColorNameSchema.options.map((name) => declaration(name, formatWebColor(sharedColors[name]))),
		...RadiusNameSchema.options.map((name) => declaration(name, formatLength(radius[name]))),
	];
}

/**
 * A multi-layer `box-shadow` value.
 *
 * **Design:** pure formatter.
 */
function formatShadow(shadow: Shadow): string {
	return shadow.layers.map(formatShadowLayer).join(", ");
}

/**
 * `var(--radius)` for the base step, `calc(var(--radius) * <factor>)` for the rest.
 *
 * **Design:** every step follows the base radius, so a theme changes one value to re-round everything.
 */
function formatRadiusStep(factor: number): string {
	const base = formatVariableReference(BASE_RADIUS);
	return factor === 1 ? base : `calc(${base} * ${formatNumber(factor)})`;
}

/**
 * The `@theme inline` block that maps tokens to Tailwind utilities (colours, shadows, radii, fonts, aliases).
 *
 * **Design:** references only (`var(--…)`), so themes switch by class without regenerating utilities.
 */
function tailwindThemeRule(source: TokenSource): CssRule {
	const { aliases, colors, shadows, radiusScale, fonts } = source.tailwindTheme;
	return rule("@theme inline", [
		...aliases.map((alias) => declaration(alias.name, formatVariableReference(alias.token))),
		...colors.map((name) => declaration(`color-${name}`, formatVariableReference(name))),
		...shadows.map((shadow) => declaration(shadow.name, formatShadow(shadow))),
		...RadiusStepSchema.options.map((step) => declaration(`radius-${step}`, formatRadiusStep(radiusScale[step]))),
		...fonts.map((font) => declaration(font, formatVariableReference(font))),
	]);
}

/**
 * `web.css`: `:root` (palette, theme-independent tokens, light theme), one rule per other theme, the admin panel's
 * re-maps, and the Tailwind `@theme inline` mapping. Theme parity is enforced before printing.
 *
 * **How to use:** `renderWebStylesheet(source)` → the file's text.
 * **Where to use:** `generateTokenStylesheets` (imported by `packages/ui`'s globals).
 * **Design:** pure renderer composed of small mappers (SRP each), printed by the one printer.
 */
export function renderWebStylesheet(source: TokenSource): string {
	const themed = ThemeNameSchema.options.map((theme) => ({ theme, declarations: themeDeclarations(source, theme) }));
	assertThemeParity("web.css", new Map(themed.map(({ theme, declarations }) => [theme, declarations.map(({ name }) => name)])));

	const themeRules = themed.map(({ theme, declarations }) => {
		const selector = WEB_THEME_SELECTORS[theme];
		return selector === DEFAULT_THEME_SELECTOR
			? rule(selector, [...paletteDeclarations(source.palette), ...themeIndependentDeclarations(source), ...declarations])
			: rule(selector, declarations);
	});

	const header = generatedNotice([
		"The web design tokens, imported by packages/ui src/styles/globals.css:",
		":root holds the palette primitives, the theme-independent tokens and the light",
		"theme; .dark and .nord hold the dark and Nord themes; .admin-app holds the admin panel's own re-maps",
		"(its dark theme is the phone's graphite); @theme inline maps tokens to Tailwind utilities.",
	]);
	return printStylesheet(header, [...themeRules, ...adminThemeRules(source), tailwindThemeRule(source)]);
}
