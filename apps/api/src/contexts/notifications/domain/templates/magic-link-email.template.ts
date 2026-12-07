import { APP_LINKS, MagicLinkEmailPropsSchema, type MagicLinkEmailProps } from "@workspace/shared";

import { BaseEmailTemplate, type CtaConfig, type EmailAccent } from "./base/base-email-template";
import type { EmailRenderContext } from "./base/email-render-context";

/**
 * Sent when a person asks to sign in without a password (@kit/magic-link). The link carries a raw,
 * single-use token and the body a six-digit code for signing in on another device; the API stores
 * only their digests.
 */
export class MagicLinkEmailTemplate extends BaseEmailTemplate<MagicLinkEmailProps> {
	/** Sample props used by the admin preview + screenshot pipeline. */
	public static readonly sampleProps: MagicLinkEmailProps = {
		to: "jamie@example.com",
		token: "5f3c9a1e7b2d4c6f8a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f",
		code: "048213",
		expiresInMinutes: 15,
	};

	public readonly key: string = "magic-link";
	public readonly propsSchema = MagicLinkEmailPropsSchema;
	public readonly subject: string = "Your sign-in link";
	protected readonly accent: EmailAccent = "indigo";
	protected readonly eyebrow: string = "Sign in";
	protected readonly heading: string = "Here's your sign-in link";

	/** The button sits in the body, above the code and the copy-link fallback. */
	protected override readonly ctaPlacement = "in-body";

	public getPreviewText(context: EmailRenderContext): string {
		return `Sign in to ${context.appName} — the link works once, for ${this.lifetime()}.`;
	}

	public override getCta(context: EmailRenderContext): CtaConfig | null {
		return { label: "Sign in", href: this.href(context) };
	}

	public renderBodyHtml(context: EmailRenderContext): string {
		return [
			this.paragraph(`Use the button below to sign in to ${this.strong(context.appName)}. No password needed.`),
			this.ctaInBody(context),
			this.paragraph("Signing in on another device? Enter this code there instead:"),
			this.otpCodeBlock(this.props.code),
			this.linkBlock(this.href(context)),
			this.note(`The link and the code work once, for ${this.strong(this.lifetime())}. Didn't ask to sign in? Ignore this email — nobody can sign in without it.`),
		].join("");
	}

	public renderBodyText(context: EmailRenderContext): string {
		return [
			`Sign in to ${context.appName} — no password needed.`,
			"",
			"Open this link to sign in:",
			this.href(context),
			"",
			`Or enter this code on the device you're signing in on: ${this.props.code}`,
			"",
			`The link and the code work once, for ${this.lifetime()}.`,
			"If you didn't ask to sign in, you can safely ignore this email.",
		].join("\n");
	}

	/** The link to the app that asked for it (its own URL when given). */
	private href(context: EmailRenderContext): string {
		const linkContext: EmailRenderContext = this.props.appUrl === undefined ? context : { ...context, appUrl: this.props.appUrl };
		return this.buildUrl(linkContext, APP_LINKS.auth.magicLink, { token: this.props.token });
	}

	private lifetime(): string {
		return `${String(this.props.expiresInMinutes)} minute${this.props.expiresInMinutes === 1 ? "" : "s"}`;
	}
}
