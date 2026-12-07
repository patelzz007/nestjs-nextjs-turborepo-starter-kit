import { accentPalettesFor, BaseEmailTemplate as KitBaseEmailTemplate, DEFAULT_EMAIL_THEME, type AccentPalette, type EmailTheme } from "@kit/email";
import type { BaseEmailProps, CtaConfig, EmailAccent } from "@workspace/shared";

// The shell, the building blocks and their escaping come from `@kit/email`; this file only brands them. Mail clients
// do not support `oklch()` or CSS variables, so the brand theme (apps/web/app/web-theme.css) is mirrored here as hex.
// Change both together.

export type { BaseEmailProps, CtaConfig, EmailAccent };
export {
	PREHEADER_FILLER,
	type AccentPalette,
	type EmailAttachmentSource,
	type EmailDarkTheme,
	type EmailDetailRow,
	type EmailStep,
	type EmailTheme,
	type EmailUnsubscribeLinks,
} from "@kit/email";

/** The product's email theme — every template renders through these values. */
export const EMAIL_THEME: EmailTheme = {
	...DEFAULT_EMAIL_THEME,
	/** Brand primary (web `--primary`, oklch 0.52 0.19 264). */
	brand: "#2d5ed4",
	/** Brand primary on dark backgrounds (web dark `--primary`). */
	brandOnDark: "#6594fa",
	/** Page background behind the card — the apps' light canvas (`--palette-neutral-50`). */
	canvas: "#f1f4f9",
	card: "#ffffff",
	divider: "#e6eaf0",
	heading: "#0f172a",
	text: "#334155",
	muted: "#64748b",
	subtle: "#94a3b8",
	/** Soft panel background (details ledger, link fallback, code tiles) — the apps' sidebar step (`--palette-neutral-40`). */
	panel: "#f5f7fb",
	/** Dark-mode equivalents (applied via `prefers-color-scheme`). */
	dark: {
		canvas: "#091018",
		card: "#0f1923",
		divider: "#1f2c3b",
		heading: "#edf2f8",
		text: "#c7d2de",
		muted: "#97a7b7",
		panel: "#16212d",
	},
	fontStack: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
	monoStack: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
	/** Card width — the de-facto standard for email (fits every client's reading pane). */
	maxWidthPx: 600,
};

/** The accent palettes of {@link EMAIL_THEME}: the brand tone follows its brand colour, the other tones are fixed. */
export const ACCENT_PALETTES: Readonly<Record<EmailAccent, AccentPalette>> = accentPalettesFor(EMAIL_THEME);

/**
 * Abstract base for every transactional email: `@kit/email`'s template in the product's theme.
 *
 * Subclasses implement the *content* contract (key, subject, accent, eyebrow, heading, body HTML/text, optional CTA);
 * the kit implements the *delivery* contract — the responsive HTML shell, the plain-text twin, the preheader, HTML
 * escaping, absolute URL building — and the building blocks, so every email shares one look by construction.
 *
 * Templates are stateless and fully controlled by the caller: construct with props, pass to
 * `EmailSenderService.send()` — nothing is read from the environment and nothing is fetched.
 */
export abstract class BaseEmailTemplate<TProps extends BaseEmailProps> extends KitBaseEmailTemplate<TProps> {
	protected override get theme(): EmailTheme {
		return EMAIL_THEME;
	}

	protected override get palettes(): Readonly<Record<EmailAccent, AccentPalette>> {
		return ACCENT_PALETTES;
	}
}
