import type { EmailAccent } from "./contracts/index";

// Mail clients do not support `oklch()` or CSS variables, so a theme is plain hex. A product mirrors its own brand here
// (its web theme in hex) by overriding `theme` and `palettes` in its base template; the kit's default is neutral.

/** Dark-mode colour overrides (applied via `prefers-color-scheme`). */
export interface EmailDarkTheme {
	readonly canvas: string;
	readonly card: string;
	/** Hairline between rows (details ledger). */
	readonly divider: string;
	readonly heading: string;
	readonly text: string;
	readonly muted: string;
	readonly panel: string;
}

/** The design tokens every template renders through. */
export interface EmailTheme {
	readonly brand: string;
	readonly brandOnDark: string;
	readonly canvas: string;
	readonly card: string;
	/** Hairline between rows (details ledger) — the only line inside the card. */
	readonly divider: string;
	readonly heading: string;
	readonly text: string;
	readonly muted: string;
	readonly subtle: string;
	readonly panel: string;
	readonly dark: EmailDarkTheme;
	readonly fontStack: string;
	readonly monoStack: string;
	readonly maxWidthPx: number;
}

/**
 * Colours the shell and building blocks use for one accent (tone). Tone is carried by colour and fill only — never by
 * bars, stripes or borders.
 */
export interface AccentPalette {
	/** The tone dot beside the eyebrow. */
	readonly solid: string;
	/** Soft tint background (highlight, callout, step numbers). */
	readonly tint: string;
	/** Text on the tint, and the eyebrow. */
	readonly onTint: string;
}

/** A neutral, brand-free theme: slate greys with a near-black brand. Products override it with their own brand. */
export const DEFAULT_EMAIL_THEME: EmailTheme = {
	brand: "#1f2937",
	brandOnDark: "#e5e7eb",
	canvas: "#f3f4f6",
	card: "#ffffff",
	divider: "#e5e7eb",
	heading: "#111827",
	text: "#374151",
	muted: "#6b7280",
	subtle: "#9ca3af",
	panel: "#f9fafb",
	dark: { canvas: "#0b0f14", card: "#111827", divider: "#1f2937", heading: "#f9fafb", text: "#d1d5db", muted: "#9ca3af", panel: "#1f2937" },
	fontStack: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
	monoStack: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
	maxWidthPx: 600,
};

/**
 * The five accent palettes for a theme: the brand tone takes the theme's brand colour; success, warning, danger and
 * info are fixed, legible tints.
 *
 * **How to use:** `accentPalettesFor(MY_THEME)`; override `palettes` in a base template to change one tone.
 * **Where to use:** a product's base template, and the kit's default.
 * **Design:** SRP — derives palettes from a theme, pure; OCP — a product replaces the table without editing the kit.
 */
export function accentPalettesFor(theme: EmailTheme): Readonly<Record<EmailAccent, AccentPalette>> {
	return {
		indigo: { solid: theme.brand, tint: "#eef3fd", onTint: "#1e40af" },
		green: { solid: "#16a34a", tint: "#effaf3", onTint: "#166534" },
		amber: { solid: "#d97706", tint: "#fffbeb", onTint: "#92400e" },
		red: { solid: "#dc2626", tint: "#fef2f2", onTint: "#991b1b" },
		sky: { solid: "#0284c7", tint: "#f0f9ff", onTint: "#075985" },
	};
}
