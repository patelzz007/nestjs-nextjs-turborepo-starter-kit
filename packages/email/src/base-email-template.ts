import type { ZodType } from "zod";

import type { EmailAccent, EmailCta, EmailRenderContext } from "./contracts/index";
import { accentPalettesFor, DEFAULT_EMAIL_THEME, type AccentPalette, type EmailTheme } from "./email-theme";
import type { EmailUnsubscribeLinks } from "./email-transport";
import { escapeHtml } from "./escape-html";

/** One row of a {@link BaseEmailTemplate.detailsCard}. */
export interface EmailDetailRow {
	readonly label: string;
	readonly value: string;
}

/** One item of a {@link BaseEmailTemplate.steps} list. */
export interface EmailStep {
	readonly title: string;
	readonly description: string;
}

/** A file to send inside the email: where the delivery step downloads it from, and its name. */
export interface EmailAttachmentSource {
	readonly filename: string;
	readonly url: string;
}

/**
 * Invisible filler placed after the preheader. Inbox previews and mobile notifications (Gmail especially) show a
 * snippet of ~100–200 characters: when the preheader is shorter, the client tops the snippet up with the body's first
 * visible text — the logo monogram, the app name and, in OTP emails, every code tile on its own line. Zero-width joiners
 * and non-breaking spaces fill that budget without showing anything.
 */
const PREHEADER_FILLER_UNIT = "&#847;&zwnj;&nbsp;";
/** Enough units to exhaust the longest client snippet (each unit counts as about two characters). */
const PREHEADER_FILLER_UNITS = 120;
export const PREHEADER_FILLER: string = PREHEADER_FILLER_UNIT.repeat(PREHEADER_FILLER_UNITS);

/** Space between the code's characters, in px; added to the left padding so the code stays centred. */
const OTP_LETTER_SPACING_PX = 10;
/** Horizontal padding inside the code tile, in px. */
const OTP_TILE_PADDING_X_PX = 22;
/** The width of the plain-text twin's rule under the title line. */
const TEXT_RULE_WIDTH = 30;

/** The kit's default palettes, for the default theme. */
const DEFAULT_PALETTES = accentPalettesFor(DEFAULT_EMAIL_THEME);

/**
 * Abstract base for every transactional email.
 *
 * Subclasses implement the *content* contract (key, subject, accent, eyebrow, heading, body HTML/text, optional CTA);
 * the base implements the *delivery* contract — the bulletproof responsive HTML shell, the plain-text twin, the
 * preheader, HTML escaping, absolute URL building — and a small kit of building blocks (`paragraph`, `detailsCard`,
 * `highlight`, `callout`, `steps`, `otpCodeBlock`, `link`, `linkBlock`) so every email shares one look by construction
 * instead of copy-pasted inline styles. Every building block escapes the values it is given; `paragraph` and `note`
 * take HTML, so interpolate user data only through `escape`, `strong` or `link`. Templates are stateless: construct
 * with props, render with the product's {@link EmailRenderContext} — nothing is read from the environment.
 *
 * **How to use:** a product makes its own base once — `abstract class AppEmail<T> extends BaseEmailTemplate<T>` that
 * overrides `theme` (its brand in hex) and, if needed, `palettes` — then writes each email as a small subclass
 * (see {@link StarterEmailTemplate} for a complete one to copy).
 * **Where to use:** every email a product sends.
 * **Design:** Template Method — the shell is fixed, content is the subclasses' (OCP); Inheritance — building blocks
 * are protected helpers; Encapsulation — escaping is built into every block, so a subclass cannot forget it.
 */
export abstract class BaseEmailTemplate<TProps extends object> {
	/** Validated-at-construction props; re-validated by the sender before send. */
	public readonly props: TProps;

	/**
	 * Keeps the props.
	 *
	 * **How to use:** `new WelcomeEmail({ to, name })` — subclasses declare content, not their own constructors.
	 * **Where to use:** a product's template registry and senders.
	 * **Design:** SRP — stores the props; validation is `propsSchema`'s.
	 */
	public constructor(props: TProps) {
		this.props = props;
	}

	/** Registry key (e.g. `login-verification`). */
	public abstract readonly key: string;

	/** Zod schema for the template's props. */
	public abstract readonly propsSchema: ZodType<TProps>;

	/** Email subject line (≤ ~78 chars, no ALL-CAPS — spam-score discipline). */
	public abstract readonly subject: string;

	/** Tone of the message — colours the eyebrow's dot and text, and the tinted blocks. */
	protected abstract readonly accent: EmailAccent;

	/** Short, sentence-case label above the heading (e.g. "Email verification") — what kind of message this is. */
	protected abstract readonly eyebrow: string;

	/** Large heading inside the email body. */
	protected abstract readonly heading: string;

	/**
	 * Where the HTML shows the CTA: `"after-body"` (the shell renders it below the body) or `"in-body"` (the template
	 * places `ctaInBody` itself — e.g. above a copy-link fallback). The plain-text twin always lists it.
	 */
	protected readonly ctaPlacement: "after-body" | "in-body" = "after-body";

	/** Hidden inbox-list preview line (preheader). */
	public abstract getPreviewText(context: EmailRenderContext): string;

	/** Body content — the part between heading and CTA/footer. */
	public abstract renderBodyHtml(context: EmailRenderContext): string;

	/** Plain-text twin of `renderBodyHtml`. */
	public abstract renderBodyText(context: EmailRenderContext): string;

	/**
	 * Files to send inside the email; none by default.
	 *
	 * **How to use:** override to return `[{ filename, url }]`; the delivery step downloads them.
	 * **Where to use:** statements, receipts, exports.
	 * **Design:** OCP — a hook with a safe default.
	 */
	public attachmentSources(): readonly EmailAttachmentSource[] {
		return [];
	}

	/**
	 * How to unsubscribe from this email, or null (the default: transactional and security email). The footer links the
	 * web page; the delivery puts the one-click endpoint in the `List-Unsubscribe` headers.
	 *
	 * **How to use:** override in marketing and digest emails.
	 * **Where to use:** any email a person may opt out of.
	 * **Design:** OCP — a hook with a safe default.
	 */
	public unsubscribeLinks(): EmailUnsubscribeLinks | null {
		return null;
	}

	/**
	 * The CTA button, or null (the default).
	 *
	 * **How to use:** override to return `{ label, href: this.buildUrl(context, "/path") }`.
	 * **Where to use:** emails with one main action.
	 * **Design:** OCP — a hook with a safe default.
	 */
	public getCta(_context: EmailRenderContext): EmailCta | null {
		return null;
	}

	/**
	 * The design tokens; the kit's neutral default. A product overrides it with its brand once, in its own base.
	 *
	 * **How to use:** `protected override get theme(): EmailTheme { return MY_THEME; }`.
	 * **Where to use:** a product's base template.
	 * **Design:** OCP — branding without editing the shell.
	 */
	protected get theme(): EmailTheme {
		return DEFAULT_EMAIL_THEME;
	}

	/**
	 * The palette of each accent; the kit's default, derived from the default theme.
	 *
	 * **How to use:** `protected override get palettes() { return accentPalettesFor(MY_THEME); }`.
	 * **Where to use:** a product's base template.
	 * **Design:** OCP — tones replaced without editing the shell.
	 */
	protected get palettes(): Readonly<Record<EmailAccent, AccentPalette>> {
		return DEFAULT_PALETTES;
	}

	/**
	 * The palette of this template's accent.
	 *
	 * **How to use:** `this.palette.tint` inside a custom block.
	 * **Where to use:** subclasses' own blocks.
	 * **Design:** SRP — one lookup.
	 */
	protected get palette(): AccentPalette {
		return this.palettes[this.accent];
	}

	/**
	 * HTML-escapes a value. Any user-controlled string that reaches an email MUST go through this — a raw `<script>` in a
	 * token would otherwise execute in the mail client.
	 *
	 * **How to use:** `this.paragraph(`Hi ${this.escape(name)}`)`.
	 * **Where to use:** every interpolation into HTML.
	 * **Design:** Encapsulation — the kit's one escaping rule ({@link escapeHtml}), reachable from every template.
	 */
	protected escape(value: string | number): string {
		return escapeHtml(value);
	}

	/**
	 * An escaped value in bold — for interpolating data into `paragraph` / `note`.
	 *
	 * **How to use:** `this.paragraph(`Your plan is ${this.strong(plan)}.`)`.
	 * **Where to use:** emphasised data in body copy.
	 * **Design:** SRP — escapes then styles.
	 */
	protected strong(value: string | number): string {
		return `<strong style="color: ${this.theme.heading};" class="email-heading">${this.escape(value)}</strong>`;
	}

	/**
	 * Builds an absolute, properly encoded action URL from a relative path; query values are percent-encoded.
	 *
	 * **How to use:** `this.buildUrl(context, "/verify", { token })`.
	 * **Where to use:** CTA and link targets.
	 * **Design:** SRP — URL building only; safe for tokens.
	 */
	protected buildUrl(context: EmailRenderContext, path: string, query?: Readonly<Record<string, string>>): string {
		const base: string = context.appUrl.replace(/\/+$/u, "");
		const safePath: string = path.startsWith("/") ? path : `/${path}`;
		const url: URL = new URL(`${base}${safePath}`);
		for (const [key, value] of Object.entries(query ?? {})) {
			url.searchParams.set(key, value);
		}
		return url.toString();
	}

	/**
	 * A body paragraph. `html` must already be safe (escape interpolations).
	 *
	 * **How to use:** `this.paragraph("Thanks for joining.")`.
	 * **Where to use:** body copy.
	 * **Design:** SRP — one styled block.
	 */
	protected paragraph(html: string): string {
		return `<p class="email-text" style="margin: 0 0 16px 0; color: ${this.theme.text}; font-size: 15px; line-height: 1.65;">${html}</p>`;
	}

	/**
	 * A small, muted note (expiry, "ignore if this wasn't you"). `html` must already be safe.
	 *
	 * **How to use:** `this.note("This link expires in 24 hours.")`.
	 * **Where to use:** secondary copy.
	 * **Design:** SRP — one styled block.
	 */
	protected note(html: string): string {
		return `<p class="email-muted" style="margin: 0 0 8px 0; color: ${this.theme.muted}; font-size: 13px; line-height: 1.6;">${html}</p>`;
	}

	/**
	 * An inline link (both values escaped).
	 *
	 * **How to use:** `this.link(url, "open your settings")`.
	 * **Where to use:** links inside copy.
	 * **Design:** SRP — one styled element; escapes both values.
	 */
	protected link(href: string, label: string): string {
		return `<a href="${this.escape(href)}" class="email-link" style="color: ${this.theme.brand}; font-weight: 600; text-decoration: underline;">${this.escape(label)}</a>`;
	}

	/**
	 * Label / value facts — device, location, key name, role… — as a quiet ledger: a soft panel, hairlines between rows.
	 *
	 * **How to use:** `this.detailsCard([{ label: "Device", value: device }])`.
	 * **Where to use:** security and receipt emails.
	 * **Design:** SRP — one styled block; escapes every value.
	 */
	protected detailsCard(rows: readonly EmailDetailRow[]): string {
		const theme = this.theme;
		const body: string = rows
			.map((row: EmailDetailRow, index: number): string => {
				const divider: string = index === 0 ? "" : `border-top: 1px solid ${theme.divider};`;
				return `
              <tr>
                <td class="email-muted email-divider" style="${divider} padding: 11px 0; width: 38%; vertical-align: top; color: ${theme.muted}; font-size: 13px; line-height: 1.5;">${this.escape(row.label)}</td>
                <td class="email-heading email-divider" style="${divider} padding: 11px 0 11px 12px; vertical-align: top; color: ${theme.heading}; font-size: 14px; font-weight: 600; line-height: 1.5; word-break: break-word;">${this.escape(row.value)}</td>
              </tr>`;
			})
			.join("");
		return `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 4px 0 24px 0;">
          <tr>
            <td class="email-panel" style="background: ${theme.panel}; border-radius: 10px; padding: 5px 18px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${body}
              </table>
            </td>
          </tr>
        </table>`;
	}

	/**
	 * A prominent, tinted statement — the one thing the reader must notice (a reward, a lock period).
	 *
	 * **How to use:** `this.highlight("RM 10 credited", "Use it on your next order")`.
	 * **Where to use:** one per email, at most.
	 * **Design:** SRP — one styled block; escapes both values.
	 */
	protected highlight(title: string, subtitle?: string): string {
		const palette: AccentPalette = this.palette;
		const subtitleHtml: string =
			subtitle === undefined ? "" : `<p style="margin: 6px 0 0 0; color: ${palette.onTint}; font-size: 13px; line-height: 1.5;">${this.escape(subtitle)}</p>`;
		return `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 4px 0 20px 0;">
          <tr>
            <td class="email-tint" align="center" style="background: ${palette.tint}; border-radius: 10px; padding: 22px 24px; text-align: center;">
              <p style="margin: 0; color: ${palette.onTint}; font-size: 19px; font-weight: 700; line-height: 1.35;">${this.escape(title)}</p>${subtitleHtml}
            </td>
          </tr>
        </table>`;
	}

	/**
	 * A tinted note — guidance the reader should not miss ("Wasn't you?"). Fill only, no bar.
	 *
	 * **How to use:** `this.callout("Wasn't you?", "Reset your password now.")`.
	 * **Where to use:** security guidance.
	 * **Design:** SRP — one styled block; escapes both values.
	 */
	protected callout(title: string, body: string): string {
		const palette: AccentPalette = this.palette;
		return `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 4px 0 20px 0;">
          <tr>
            <td class="email-tint" style="background: ${palette.tint}; border-radius: 10px; padding: 16px 18px;">
              <p style="margin: 0 0 4px 0; color: ${palette.onTint}; font-size: 14px; font-weight: 700; line-height: 1.4;">${this.escape(title)}</p>
              <p style="margin: 0; color: ${palette.onTint}; font-size: 13px; line-height: 1.55;">${this.escape(body)}</p>
            </td>
          </tr>
        </table>`;
	}

	/**
	 * A numbered list of steps (title + description).
	 *
	 * **How to use:** `this.steps([{ title: "Install", description: "…" }])`.
	 * **Where to use:** onboarding and how-to emails.
	 * **Design:** SRP — one styled block; escapes every value.
	 */
	protected steps(items: readonly EmailStep[]): string {
		const theme = this.theme;
		const palette = this.palette;
		const rows: string = items
			.map(
				(item: EmailStep, index: number): string => `
          <tr>
            <td style="width: 36px; padding: 0 0 14px 0; vertical-align: top;">
              <table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" style="width: 26px; height: 26px; border-radius: 13px; background: ${palette.tint}; color: ${palette.onTint}; font-size: 13px; font-weight: 700; line-height: 26px; text-align: center;">${String(index + 1)}</td></tr></table>
            </td>
            <td style="padding: 2px 0 14px 4px; vertical-align: top;">
              <p class="email-heading" style="margin: 0; color: ${theme.heading}; font-size: 15px; font-weight: 600; line-height: 1.4;">${this.escape(item.title)}</p>
              <p class="email-muted" style="margin: 2px 0 0 0; color: ${theme.muted}; font-size: 13px; line-height: 1.55;">${this.escape(item.description)}</p>
            </td>
          </tr>`,
			)
			.join("");
		return `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 4px 0 10px 0;">${rows}
        </table>`;
	}

	/**
	 * A one-time code as ONE string in one tile, spaced out for reading. A single text node is what makes it copy as
	 * "482916" in one tap, and keeps inbox snippets and screen readers from reading it as separate cells.
	 *
	 * **How to use:** `this.otpCodeBlock(code)`.
	 * **Where to use:** verification and sign-in codes.
	 * **Design:** SRP — one styled block; escapes the code.
	 */
	protected otpCodeBlock(code: string | number): string {
		const theme = this.theme;
		return `
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 8px auto 20px auto;">
          <tr>
            <td class="email-otp-tile" align="center" style="padding: 14px ${String(OTP_TILE_PADDING_X_PX)}px 14px ${String(OTP_TILE_PADDING_X_PX + OTP_LETTER_SPACING_PX)}px; background: ${theme.panel}; border-radius: 10px; font-family: ${theme.monoStack}; font-size: 30px; font-weight: 700; line-height: 36px; letter-spacing: ${String(OTP_LETTER_SPACING_PX)}px; color: ${theme.heading}; text-align: center; white-space: nowrap;">${this.escape(String(code))}</td>
          </tr>
        </table>`;
	}

	/**
	 * A bulletproof table-based CTA button (brand colour, every client).
	 *
	 * **How to use:** `this.ctaButton({ label, href })`.
	 * **Where to use:** the shell, and templates that place their CTA in the body.
	 * **Design:** SRP — one styled element; escapes both values.
	 */
	protected ctaButton(cta: EmailCta): string {
		const theme = this.theme;
		return `
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 8px 0 24px 0;">
          <tr>
            <td class="email-cta" style="background: ${theme.brand}; border-radius: 8px;">
              <a href="${this.escape(cta.href)}" style="display: inline-block; padding: 13px 26px; font-family: ${theme.fontStack}; font-size: 15px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 8px;">${this.escape(cta.label)}</a>
            </td>
          </tr>
        </table>`;
	}

	/**
	 * This template's CTA, rendered where the body places it (`ctaPlacement: "in-body"`).
	 *
	 * **How to use:** `${this.ctaInBody(context)}${this.linkBlock(href)}` in `renderBodyHtml`.
	 * **Where to use:** templates with `ctaPlacement = "in-body"`.
	 * **Design:** SRP — renders the hook's CTA.
	 */
	protected ctaInBody(context: EmailRenderContext): string {
		const cta: EmailCta | null = this.getCta(context);
		return cta === null ? "" : this.ctaButton(cta);
	}

	/**
	 * The "Button not working?" fallback with the raw link.
	 *
	 * **How to use:** `this.linkBlock(href)` under an in-body CTA.
	 * **Where to use:** emails whose link must work in every client.
	 * **Design:** SRP — one styled block; escapes the link.
	 */
	protected linkBlock(href: string): string {
		const theme = this.theme;
		return `
        <p class="email-muted" style="margin: 0 0 6px 0; color: ${theme.muted}; font-size: 12px; line-height: 1.5;">Button not working? Paste this link into your browser:</p>
        <p class="email-panel" style="margin: 0 0 20px 0; background: ${theme.panel}; border-radius: 8px; padding: 10px 12px; font-family: ${theme.monoStack}; font-size: 12px; line-height: 1.5; color: ${theme.text}; word-break: break-all;">${this.escape(href)}</p>`;
	}

	/**
	 * The full standalone HTML document (usable in an iframe `srcdoc` and in mail clients).
	 *
	 * **How to use:** `template.renderHtml(context)`.
	 * **Where to use:** the delivery step and the product's email preview.
	 * **Design:** Template Method — the fixed shell around the subclass's body.
	 */
	public renderHtml(context: EmailRenderContext): string {
		const palette: AccentPalette = this.palette;
		const cta: EmailCta | null = this.getCta(context);
		const year: number = new Date().getFullYear();
		const theme: EmailTheme = this.theme;
		const monogram: string = this.escape(context.appName.trim().charAt(0).toUpperCase());
		const supportLine: string =
			context.supportEmail === undefined
				? ""
				: `<p style="margin: 4px 0 0 0;">Questions? Reach us at <a href="mailto:${this.escape(context.supportEmail)}" style="color: ${theme.subtle}; text-decoration: underline;">${this.escape(context.supportEmail)}</a></p>`;

		return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <meta name="x-apple-disable-message-reformatting">
  <title>${this.escape(this.subject)}</title>
  <style>
    @media (max-width: 620px) {
      .email-card-inner { padding: 30px 22px 26px 22px !important; }
      .email-h1 { font-size: 22px !important; }
    }
    @media (prefers-color-scheme: dark) {
      .email-body, .email-canvas { background-color: ${theme.dark.canvas} !important; }
      .email-card { background-color: ${theme.dark.card} !important; }
      .email-heading, .email-h1, .email-brand-name { color: ${theme.dark.heading} !important; }
      .email-text { color: ${theme.dark.text} !important; }
      .email-muted, .email-footer { color: ${theme.dark.muted} !important; }
      .email-eyebrow { color: ${theme.dark.muted} !important; }
      .email-panel, .email-otp-tile { background-color: ${theme.dark.panel} !important; color: ${theme.dark.heading} !important; }
      .email-divider { border-top-color: ${theme.dark.divider} !important; }
      .email-link { color: ${theme.brandOnDark} !important; }
    }
  </style>
</head>
<body class="email-body" style="margin: 0; padding: 0; background-color: ${theme.canvas}; font-family: ${theme.fontStack}; -webkit-font-smoothing: antialiased;">
  <span style="display: none !important; visibility: hidden; opacity: 0; color: transparent; height: 0; width: 0; overflow: hidden; mso-hide: all;">${this.escape(this.getPreviewText(context))}${PREHEADER_FILLER}</span>
  <table role="presentation" class="email-canvas" width="100%" cellpadding="0" cellspacing="0" bgcolor="${theme.canvas}" style="width: 100%; background-color: ${theme.canvas};">
    <tr>
      <td align="center" style="padding: 32px 12px 40px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: ${String(theme.maxWidthPx)}px; margin: 0 auto;">
          <tr>
            <td style="padding: 0 4px 18px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="width: 34px; height: 34px; border-radius: 8px; background: ${theme.brand}; color: #ffffff; font-size: 17px; font-weight: 700; line-height: 34px; text-align: center;">${monogram}</td>
                  <td class="email-brand-name" style="padding-left: 10px; color: ${theme.heading}; font-size: 17px; font-weight: 700; letter-spacing: -0.01em;">${this.escape(context.appName)}</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="email-card" style="background: ${theme.card}; border-radius: 14px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td class="email-card-inner" style="padding: 40px 44px 36px 44px;">
                    <p class="email-eyebrow" style="margin: 0 0 12px 0; color: ${palette.onTint}; font-size: 13px; font-weight: 600; line-height: 20px;"><span style="display: inline-block; width: 8px; height: 8px; margin: 0 8px 1px 0; border-radius: 4px; background: ${palette.solid}; vertical-align: middle;"></span>${this.escape(this.eyebrow)}</p>
                    <h1 class="email-h1" style="margin: 0 0 20px 0; color: ${theme.heading}; font-size: 26px; font-weight: 700; line-height: 1.25; letter-spacing: -0.015em;">${this.escape(this.heading)}</h1>
                    ${this.renderBodyHtml(context)}
                    ${cta !== null && this.ctaPlacement === "after-body" ? this.ctaButton(cta) : ""}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="email-footer" align="center" style="padding: 20px 16px 0 16px; color: ${theme.subtle}; font-size: 12px; line-height: 1.6; text-align: center;">
              <p style="margin: 0;">You're receiving this because you have an account with <a href="${this.escape(context.appUrl)}" style="color: ${theme.subtle}; text-decoration: underline;">${this.escape(context.appName)}</a>.</p>
              ${supportLine}
              ${this.unsubscribeLine(theme.subtle)}
              <p style="margin: 4px 0 0 0;">&copy; ${String(year)} ${this.escape(context.appName)}. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
	}

	/**
	 * The plain-text twin of `renderHtml` — every email ships with both.
	 *
	 * **How to use:** `template.renderText(context)`.
	 * **Where to use:** the delivery step.
	 * **Design:** Template Method — the fixed text frame around the subclass's text body.
	 */
	public renderText(context: EmailRenderContext): string {
		const cta: EmailCta | null = this.getCta(context);
		const year: number = new Date().getFullYear();
		const lines: string[] = [`${context.appName} — ${this.eyebrow}`, "".padEnd(TEXT_RULE_WIDTH, "━"), "", this.heading, "", this.renderBodyText(context), ""];
		if (cta !== null) {
			lines.push(`Action: ${cta.label}`, "", cta.href, "");
		}
		if (context.supportEmail !== undefined) {
			lines.push(`Questions? ${context.supportEmail}`, "");
		}
		const unsubscribe = this.unsubscribeLinks();
		if (unsubscribe !== null) {
			lines.push(`Unsubscribe: ${unsubscribe.pageUrl}`, "");
		}
		lines.push(`© ${String(year)} ${context.appName}. All rights reserved.`);
		return lines.join("\n");
	}

	/**
	 * The footer's unsubscribe line, or nothing for a transactional email.
	 *
	 * **Design:** SRP — one footer line.
	 */
	private unsubscribeLine(color: string): string {
		const links = this.unsubscribeLinks();
		return links === null
			? ""
			: `<p style="margin: 4px 0 0 0;"><a href="${this.escape(links.pageUrl)}" style="color: ${color}; text-decoration: underline;">Unsubscribe from these emails</a></p>`;
	}
}
