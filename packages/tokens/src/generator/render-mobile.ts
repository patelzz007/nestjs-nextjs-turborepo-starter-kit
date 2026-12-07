// ============================================
// generator/render-mobile.ts — generated/mobile.css
// ============================================
// Uniwind's theming format (ADR 032), imported by apps/mobile's global.css:
//
//   @custom-variant nord (…);   one per theme beyond light and dark
//   @layer theme { :root { @variant light { … } @variant dark { … } @variant nord { … } } }
//   @theme inline { --color-card: var(--card); … --radius-lg: 0.625rem; … --text-h1: 28px; … }
//
// The web's variable names, with the mobile app's own values (ADR 079): `mobileThemeOverrides` re-maps any
// themed role for the phone, and `mobileComponentColors` adds the colours of one component (the floating
// tab bar: `--tab-bar`, utility `bg-tab-bar`) that no theme role may move. Each variant carries a
// LITERAL value for every variable (references resolved for that theme), so the
// native runtime never has to follow a `var()` chain; the `@theme inline`
// mapping gives the same utility names as the web (`bg-card`, `rounded-lg`).
// The phone's own type scale and radii (mobile-typography.ts) add `text-<role>`
// (size and line height in one utility: `text-h1`, `text-body`, `text-caption`)
// and `rounded-<name>` (`rounded-button`, `rounded-card`, `rounded-card-lg`).
// Web-chrome tokens (z-index layers, sidebar widths, switch geometry, easing,
// the web font variables, the web's chrome type sizes, shadows) are not part of it.

import type { ColorTokenName, MobileThemeName, ThemeName, TokenSource } from "../schema";
import {
	MobileComponentColorNameSchema,
	MobileRadiusNameSchema,
	MobileTextRoleSchema,
	RadiusNameSchema,
	RadiusStepSchema,
	SharedColorNameSchema,
	MobileThemeNameSchema,
	ThemeNameSchema,
	ThemeRoleSchema,
} from "../schema";
import { createColorLookups, resolveColorValue } from "../resolve";
import { colorToken } from "../value";
import { BASE_RADIUS, generatedNotice } from "./common";
import type { CssDeclaration } from "./css";
import { declaration, printStylesheet, rule, statement } from "./css";
import { formatColorLiteral, formatLength, formatVariableReference } from "./format";
import { assertThemeParity } from "./parity";

/** The themes Uniwind defines variants for itself (it also matches them to the OS colour scheme). */
const UNIWIND_BUILT_IN_THEMES: readonly MobileThemeName[] = ["light", "dark"];

/** The shared theme the phone's own themes build on: they inherit every role they do not set from it. */
const MOBILE_ONLY_BASE_THEME: ThemeName = "dark";

/**
 * The shared theme behind `theme`: itself, or the base for a theme only the phone has.
 *
 * **Design:** a Zod membership check, not a type cast.
 */
function sharedThemeOf(theme: MobileThemeName): ThemeName {
	return ThemeNameSchema.safeParse(theme).data ?? MOBILE_ONLY_BASE_THEME;
}

/**
 * `@custom-variant <theme> (…)` for every other theme, exactly as Uniwind writes one into its own
 * generated stylesheet for an `extraThemes` entry. Declared here as well because Uniwind compiles this
 * file while it discovers the themes, before its own stylesheet knows the new one: without it, adding a
 * theme fails on the first build ("Cannot use `@variant` with unknown variant").
 *
 * **Design:** derived from the theme list, so a new theme needs no change here (OCP).
 */
function customThemeVariants(): readonly string[] {
	return MobileThemeNameSchema.options
		.filter((theme) => !UNIWIND_BUILT_IN_THEMES.includes(theme))
		.map((theme) => `@custom-variant ${theme} (&:where(.${theme}, .${theme} *))`);
}

/**
 * `source` with the mobile app's re-maps for `theme` applied to that theme (MOBILE_THEME_OVERRIDES).
 *
 * **Design:** pure (a new source, never a mutated one); later layers win: shared theme, base re-maps, theme re-maps.
 */
function withMobileOverrides(source: TokenSource, theme: MobileThemeName): TokenSource {
	const shared = sharedThemeOf(theme);
	return { ...source, themes: { ...source.themes, [shared]: { ...source.themes[shared], ...source.mobileThemeOverrides[shared], ...source.mobileThemeOverrides[theme] } } };
}

/**
 * Every variable one Uniwind theme variant declares, each with a literal value (the mobile app's re-maps and
 * component colours applied).
 *
 * **Design:** literal values only — React Native cannot follow `var()` chains, so references are resolved here.
 */
function variantDeclarations(source: TokenSource, theme: MobileThemeName): readonly CssDeclaration[] {
	const lookups = createColorLookups(withMobileOverrides(source, theme), sharedThemeOf(theme));
	const literal = (name: ColorTokenName): string => formatColorLiteral(resolveColorValue(colorToken(name), lookups));
	return [
		...ThemeRoleSchema.options.map((role) => declaration(role, literal(role))),
		...SharedColorNameSchema.options.map((name) => declaration(name, literal(name))),
		...MobileComponentColorNameSchema.options.map((name) => declaration(name, formatColorLiteral(resolveColorValue(source.mobileComponentColors[theme][name], lookups)))),
		...RadiusNameSchema.options.map((name) => declaration(name, formatLength(source.radius[name]))),
	];
}

/**
 * `mobile.css`: one Uniwind `@variant` per theme (every value literal, parity checked), plus the `@theme inline`
 * mapping to the web's utility names and the phone's own type roles and radii.
 *
 * **How to use:** `renderMobileStylesheet(source)` → the file's text.
 * **Where to use:** `generateTokenStylesheets`.
 * **Design:** pure renderer over the CSS tree; theme parity enforced before printing.
 */
export function renderMobileStylesheet(source: TokenSource): string {
	const variants = MobileThemeNameSchema.options.map((theme) => ({ theme, declarations: variantDeclarations(source, theme) }));
	assertThemeParity("mobile.css", new Map(variants.map(({ theme, declarations }) => [theme, declarations.map(({ name }) => name)])));

	const baseRadius = source.radius[BASE_RADIUS];
	const { colors, radiusScale } = source.tailwindTheme;
	const themeMapping = rule("@theme inline", [
		...colors.map((name) => declaration(`color-${name}`, formatVariableReference(name))),
		...MobileComponentColorNameSchema.options.map((name) => declaration(`color-${name}`, formatVariableReference(name))),
		...RadiusStepSchema.options.map((step) => declaration(`radius-${step}`, formatLength({ ...baseRadius, value: baseRadius.value * radiusScale[step] }))),
		...MobileRadiusNameSchema.options.map((name) => declaration(`radius-${name}`, formatLength(source.mobileRadii[name]))),
		...MobileTextRoleSchema.options.flatMap((role) => [
			declaration(`text-${role}`, formatLength(source.mobileTypeScale[role].size)),
			declaration(`text-${role}--line-height`, formatLength(source.mobileTypeScale[role].lineHeight)),
		]),
	]);

	const header = generatedNotice([
		"The mobile design tokens in Uniwind's theme format (ADR 032), imported by",
		"apps/mobile's global.css: one @variant per theme, every value literal, plus the",
		"@theme inline mapping that gives the web's utility names (bg-card, rounded-lg)",
		"and the phone's own type roles and radii (text-h1, rounded-card).",
	]);
	return printStylesheet(header, [
		...customThemeVariants().map(statement),
		rule("@layer theme", [
			rule(
				":root",
				variants.map(({ theme, declarations }) => rule(`@variant ${theme}`, declarations)),
			),
		]),
		themeMapping,
	]);
}
