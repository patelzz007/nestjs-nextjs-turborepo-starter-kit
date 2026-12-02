// Applies the appearance preference through Uniwind (ADR 032): `system`
// follows the OS (and its changes); any other preference forces that theme.

import { Appearance } from "react-native";
import { Uniwind } from "uniwind";
import { z } from "zod";

import { ThemePreferenceSchema, type ThemePreference } from "../../lib/secure-store";

/** The themes of their own (Nord, Harbour…): every preference Uniwind does not map onto the OS colour scheme itself. */
const OwnThemeSchema = ThemePreferenceSchema.exclude(["system", "light", "dark"]);
type OwnTheme = z.output<typeof OwnThemeSchema>;

/**
 * Each theme of its own's lightness, which native controls are pinned to. A record, so a theme
 * added to the preference cannot ship without saying whether its controls are drawn light or dark.
 */
export const OWN_THEME_COLOR_SCHEME: Readonly<Record<OwnTheme, "light" | "dark">> = {
	nord: "dark",
	"current-dark": "dark",
	harbour: "dark",
	mocha: "dark",
};

export function applyThemePreference(theme: ThemePreference): void {
	Uniwind.setTheme(theme);
	// For a theme of its own Uniwind leaves the OS colour scheme on the system setting, so native
	// controls (keyboard, alerts, the status bar's `auto` style) would follow the OS, not the app. Pin them
	// to the theme's own lightness.
	const own = OwnThemeSchema.safeParse(theme);
	if (own.success) {
		Appearance.setColorScheme(OWN_THEME_COLOR_SCHEME[own.data]);
	}
}
