// ============================================
// generator/render-mobile-assets.ts — the Expo app's launch assets (ADR 043)
// ============================================
// What the phone shows before any JavaScript runs, from the brand mark
// (brand.ts) and the `splash` colours (semantic.ts):
//
// - app-icon.png: 1024 px, the white mark on a full `splash` square — iOS and
//   Android mask the corners themselves
// - splash-icon.png: 1024 px, the white mark alone on transparency — the native
//   splash screen draws it centred on the `splash` colour
// - launch-colors.json: those two colours as #rrggbb, read by app.config.ts, so
//   the native splash and the in-app launch screen are one colour
//
// scripts/generate.ts copies them into apps/mobile/assets/.

import { BRAND_MARK_FACETS, BRAND_MARK_SIZE } from "../brand";
import type { TokenSource } from "../schema";
import { createColorLookups, resolveColorValue } from "../resolve";
import { colorToken } from "../value";
import { encodePng } from "./png";
import { rasterizeTile, type TileSpec } from "./raster";
import { formatSrgbHex } from "./srgb-hex";

/** The size stores and launchers ask for. */
export const MOBILE_ASSET_PIXELS = 1024;
/** The mark covers half the app icon: inside Android's adaptive-icon safe zone. */
const APP_ICON_MARK_SCALE = 0.5;
/** The splash image is the mark alone, edge to edge: the platform sizes it. */
const SPLASH_MARK_SCALE = 1;
const NO_RADIUS = 0;
/** The splash colours are shared (the same in every theme), so either theme resolves them. */
const COLOR_THEME = "light";

export interface LaunchColors {
	readonly backgroundColor: string;
	readonly foregroundColor: string;
}

/**
 * The `splash` and `splash-foreground` colours as `#rrggbb` (native splash screens take only sRGB hex).
 *
 * **How to use:** `launchColors(TOKENS).backgroundColor`.
 * **Where to use:** the renderers below and `launch-colors.json`.
 * **Design:** one resolution of the launch colours shared by every launch asset (DRY).
 */
export function launchColors(source: TokenSource): LaunchColors {
	const lookups = createColorLookups(source, COLOR_THEME);
	return {
		backgroundColor: formatSrgbHex(resolveColorValue(colorToken("splash"), lookups)),
		foregroundColor: formatSrgbHex(resolveColorValue(colorToken("splash-foreground"), lookups)),
	};
}

/**
 * A square tile spec with the mark scaled and centred (`tileColor` null: no tile).
 *
 * **Design:** one spec builder for both launch images (DRY).
 */
function markSpec(colors: LaunchColors, markScale: number, tileColor: string | null): TileSpec {
	return { size: BRAND_MARK_SIZE, radius: NO_RADIUS, markScale, markOffset: (BRAND_MARK_SIZE * (1 - markScale)) / 2, tileColor, markColor: colors.foregroundColor };
}

/**
 * The 1024 px app icon: the mark at half size on a full `splash` square (the platforms mask the corners).
 *
 * **How to use:** `renderAppIcon(source)` → the PNG's bytes.
 * **Where to use:** `generateTokenStylesheets` (copied into `apps/mobile/assets/`).
 * **Design:** pure renderer.
 */
export function renderAppIcon(source: TokenSource): Uint8Array {
	const colors = launchColors(source);
	return encodePng(
		MOBILE_ASSET_PIXELS,
		MOBILE_ASSET_PIXELS,
		rasterizeTile(markSpec(colors, APP_ICON_MARK_SCALE, colors.backgroundColor), BRAND_MARK_FACETS, MOBILE_ASSET_PIXELS),
	);
}

/**
 * The 1024 px splash image: the mark alone, edge to edge, on transparency (the native splash centres it on the
 * `splash` colour).
 *
 * **How to use:** `renderSplashIcon(source)` → the PNG's bytes.
 * **Where to use:** `generateTokenStylesheets`.
 * **Design:** pure renderer.
 */
export function renderSplashIcon(source: TokenSource): Uint8Array {
	return encodePng(MOBILE_ASSET_PIXELS, MOBILE_ASSET_PIXELS, rasterizeTile(markSpec(launchColors(source), SPLASH_MARK_SCALE, null), BRAND_MARK_FACETS, MOBILE_ASSET_PIXELS));
}

/**
 * `launch-colors.json`: the launch colours for `app.config.ts`, so the native splash and the in-app launch screen
 * match.
 *
 * **How to use:** `renderLaunchColorsJson(source)` → the file's text.
 * **Where to use:** `generateTokenStylesheets`.
 * **Design:** deterministic serialisation (tab indent, trailing newline).
 */
export function renderLaunchColorsJson(source: TokenSource): string {
	return `${JSON.stringify(launchColors(source), null, "\t")}\n`;
}
