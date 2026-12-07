// ============================================
// theme-names.ts — the themes, as plain data for the apps
// ============================================
// The pickers (web theme menu, docs toggle, mobile Appearance) and the code
// that styles platform chrome by theme (the web `dark:` variant, the mobile
// status bar and native controls) read these lists, never their own copies.

import type { MobileOnlyThemeName, ThemeName } from "./schema";

/** Every theme, in the order a picker lists them (the schema's order — `theme-names.test.ts` keeps them equal). */
export const THEME_NAMES: readonly ThemeName[] = ["light", "dark", "nord"];

/**
 * The themes whose surfaces are dark. The web's `dark:` variant applies under each (`.dark`, `.nord`), and
 * each platform draws its own chrome dark for them (scrollbars, native controls, the status bar).
 */
export const DARK_THEME_NAMES: readonly ThemeName[] = ["dark", "nord"];

/** The phone's own themes, all dark, in the order its picker lists them after the shared ones. */
export const MOBILE_ONLY_THEME_NAMES: readonly MobileOnlyThemeName[] = ["current-dark", "harbour", "mocha"];

/**
 * Whether `theme` (a theme name, or anything a store returned) is one of {@link DARK_THEME_NAMES} or
 * {@link MOBILE_ONLY_THEME_NAMES}.
 *
 * **How to use:** `isDarkTheme(resolvedTheme)` → `true` for `dark`, `nord`, `harbour`, …
 * **Where to use:** chrome that must follow the theme's darkness (status bar, `color-scheme`).
 * **Design:** accepts any string (untrusted storage) and answers by membership, never by cast.
 */
export function isDarkTheme(theme: string | undefined): boolean {
	return [...DARK_THEME_NAMES, ...MOBILE_ONLY_THEME_NAMES].some((name) => name === theme);
}

/**
 * The theme after `current` in {@link THEME_NAMES}, wrapping around; `dark` when `current` is not a theme (not
 * resolved yet).
 *
 * **How to use:** `setTheme(nextThemeName(theme))`.
 * **Where to use:** theme toggle buttons.
 * **Design:** table-driven (`NEXT_THEME_NAME`), so the cycle is data a test checks.
 */
export function nextThemeName(current: string | undefined): ThemeName {
	const theme = THEME_NAMES.find((name) => name === current);
	return theme === undefined ? "dark" : NEXT_THEME_NAME[theme];
}

/** Each theme's successor in {@link THEME_NAMES}, wrapping around (`theme-names.test.ts` keeps the two in step). */
export const NEXT_THEME_NAME: Readonly<Record<ThemeName, ThemeName>> = { light: "dark", dark: "nord", nord: "light" };
