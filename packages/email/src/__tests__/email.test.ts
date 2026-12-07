import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
	accentPalettesFor,
	BaseEmailTemplate,
	DEFAULT_EMAIL_THEME,
	EmailAccentSchema,
	EmailCtaSchema,
	EmailRenderContextSchema,
	EmailTransport,
	EmailTransportError,
	escapeHtml,
	listUnsubscribeHeaders,
	PREHEADER_FILLER,
	StarterEmailPropsSchema,
	StarterEmailTemplate,
	type AccentPalette,
	type EmailAccent,
	type EmailAttachmentSource,
	type EmailCta,
	type EmailDeliveryReceipt,
	type EmailRenderContext,
	type EmailTheme,
	type EmailUnsubscribeLinks,
	type OutboundEmail,
} from "../index";

const CONTEXT: EmailRenderContext = { appName: "acme", appUrl: "https://app.acme.test/", supportEmail: "help@acme.test" };
const BARE_CONTEXT: EmailRenderContext = { appName: "Acme", appUrl: "https://app.acme.test" };
const BRAND: EmailTheme = { ...DEFAULT_EMAIL_THEME, brand: "#2d5ed4" };

/** A digest that uses every remaining block: an in-body CTA with a link fallback, a code, a highlight, unsubscribe, files, its own brand. */
class DigestEmail extends BaseEmailTemplate<{ readonly to: string; readonly code: string }> {
	public readonly key = "digest";
	public readonly propsSchema: z.ZodType<{ readonly to: string; readonly code: string }> = z.object({ to: z.string(), code: z.string() });
	public readonly subject = "Your <weekly> digest";
	protected readonly accent: EmailAccent = "indigo";
	protected readonly eyebrow = "Digest";
	protected readonly heading = "This week";
	protected override readonly ctaPlacement = "in-body";

	public getPreviewText(): string {
		return "Preview";
	}

	public renderBodyHtml(context: EmailRenderContext): string {
		const href = this.buildUrl(context, "digest", { week: "a b&c" });
		return [
			this.detailsCard([
				{ label: "Week", value: "48" },
				{ label: "Orders", value: "12" },
			]),
			this.highlight("3 new rewards"),
			this.highlight("Locked", "for 15 minutes"),
			this.otpCodeBlock(this.props.code),
			this.link(href, "open"),
			this.ctaInBody(context),
			this.linkBlock(href),
		].join("");
	}

	public renderBodyText(): string {
		return "Text body";
	}

	public override getCta(context: EmailRenderContext): EmailCta {
		return { label: "Open", href: this.buildUrl(context, "/digest") };
	}

	public override unsubscribeLinks(): EmailUnsubscribeLinks {
		return { pageUrl: "https://app.acme.test/unsubscribe", oneClickUrl: "https://api.acme.test/u/1" };
	}

	public override attachmentSources(): readonly EmailAttachmentSource[] {
		return [{ filename: "digest.pdf", url: "https://files.acme.test/d.pdf" }];
	}

	protected override get theme(): EmailTheme {
		return BRAND;
	}

	protected override get palettes(): Readonly<Record<EmailAccent, AccentPalette>> {
		return accentPalettesFor(BRAND);
	}
}

/** The plainest template: no CTA, defaults everywhere. */
class PlainEmail extends BaseEmailTemplate<{ readonly to: string }> {
	public readonly key = "plain";
	public readonly propsSchema: z.ZodType<{ readonly to: string }> = z.object({ to: z.string() });
	public readonly subject = "Plain";
	protected readonly accent: EmailAccent = "red";
	protected readonly eyebrow = "Notice";
	protected readonly heading = "Heads up";

	public getPreviewText(): string {
		return "p";
	}

	public renderBodyHtml(context: EmailRenderContext): string {
		return `${this.paragraph("Body")}${this.ctaInBody(context)}`;
	}

	public renderBodyText(): string {
		return "Body";
	}
}

describe("StarterEmailTemplate", () => {
	const starter = new StarterEmailTemplate({ to: "sam@example.com", name: "Sam <admin>", actionPath: "/getting-started" });

	it("renders the shell with the escaped content, the preheader and the CTA after the body", () => {
		const html = starter.renderHtml(CONTEXT);
		expect(html).toContain("<!DOCTYPE html>");
		expect(html).toContain("Sam &lt;admin&gt;");
		expect(html).not.toContain("Sam <admin>");
		expect(html).toContain(`Three steps to get the most out of acme.${PREHEADER_FILLER}`);
		expect(html).toContain('href="https://app.acme.test/getting-started?source=email"');
		expect(html).toContain(">A</td>");
		expect(html).toContain("mailto:help@acme.test");
		expect(html).toContain("Complete your profile");
		expect(html).toContain("Signed up as");
		expect(html).toContain(DEFAULT_EMAIL_THEME.brand);
		expect(html).not.toContain("Unsubscribe from these emails");
		expect(starter.attachmentSources()).toStrictEqual([]);
		expect(starter.unsubscribeLinks()).toBeNull();
	});

	it("renders the plain-text twin with the action and the support line", () => {
		const text = starter.renderText(CONTEXT);
		expect(text).toContain("acme — Getting started");
		expect(text).toContain("Hi Sam <admin>, your acme account is ready.");
		expect(text).toContain("Action: Get started\n\nhttps://app.acme.test/getting-started?source=email");
		expect(text).toContain("Questions? help@acme.test");
	});

	it("validates its props with its schema", () => {
		expect(StarterEmailPropsSchema.safeParse({ to: "x", name: "a", actionPath: "/" }).success).toBe(false);
		expect(starter.propsSchema.parse(starter.props)).toStrictEqual(starter.props);
		expect(starter.key).toBe("starter");
	});
});

describe("BaseEmailTemplate", () => {
	it("places an in-body CTA with its link fallback, escapes every block, and links unsubscribe in both twins", () => {
		const digest = new DigestEmail({ to: "a@example.com", code: "482916" });
		const html = digest.renderHtml(CONTEXT);
		expect(html.match(/>Open<\/a>/gu)).toHaveLength(1);
		expect(html).toContain("Button not working?");
		expect(html).toContain("https://app.acme.test/digest?week=a+b%26c");
		expect(html).toContain("482916");
		expect(html).toContain("for 15 minutes");
		expect(html).toContain("Your &lt;weekly&gt; digest");
		expect(html).toContain("Unsubscribe from these emails");
		expect(html).toContain("#2d5ed4");
		expect(digest.renderText(BARE_CONTEXT)).toContain("Unsubscribe: https://app.acme.test/unsubscribe");
		expect(digest.attachmentSources()).toHaveLength(1);
	});

	it("leaves out the CTA, the support line and the unsubscribe line when there are none", () => {
		const plain = new PlainEmail({ to: "a@example.com" });
		const html = plain.renderHtml(BARE_CONTEXT);
		expect(html).not.toContain("email-cta");
		expect(html).not.toContain("Questions?");
		const text = plain.renderText(BARE_CONTEXT);
		expect(text).not.toContain("Action:");
		expect(text).not.toContain("Questions?");
		expect(plain.getCta(BARE_CONTEXT)).toBeNull();
	});
});

describe("the theme and palettes", () => {
	it("derive the brand tone from the theme and keep the other tones fixed", () => {
		const palettes = accentPalettesFor(BRAND);
		expect(palettes.indigo.solid).toBe("#2d5ed4");
		expect(Object.keys(palettes).sort()).toStrictEqual([...EmailAccentSchema.options].sort());
	});
});

describe("the transport port", () => {
	/** A transport that records what it was given. */
	class RecordingTransport extends EmailTransport {
		public readonly provider = "recording";
		public readonly sent: OutboundEmail[] = [];

		public deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt> {
			this.sent.push(email);
			return Promise.resolve({ providerMessageId: `msg_${email.emailLogId}` });
		}
	}

	it("delivers through a subclass and answers a receipt", async () => {
		const transport = new RecordingTransport();
		const email: OutboundEmail = {
			emailLogId: "1",
			templateKey: "starter",
			from: "a@acme.test",
			to: "b@acme.test",
			subject: "s",
			html: "<p>h</p>",
			text: "h",
			cc: [],
			bcc: [],
			replyTo: undefined,
			headers: listUnsubscribeHeaders(null),
			attachments: [],
		};
		await expect(transport.deliver(email)).resolves.toStrictEqual({ providerMessageId: "msg_1" });
		expect(transport.sent).toHaveLength(1);
	});

	it("names a failure's kind, and builds the RFC 8058 headers", () => {
		const error = new EmailTransportError("quota", "rate-limited", { cause: new Error("429") });
		expect({ name: error.name, kind: error.kind, message: error.message }).toStrictEqual({ name: "EmailTransportError", kind: "rate-limited", message: "quota" });
		expect(listUnsubscribeHeaders({ pageUrl: "https://a/p", oneClickUrl: "https://a/o" })).toStrictEqual({
			"List-Unsubscribe": "<https://a/o>",
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
		});
	});
});

describe("escapeHtml", () => {
	it("escapes the five HTML-special characters and stringifies numbers", () => {
		expect(escapeHtml(`<a href="x">Tom & 'Jo'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jo&#39;&lt;/a&gt;");
		expect(escapeHtml(42)).toBe("42");
	});
});

describe("the contracts", () => {
	it("validate the render context and CTA", () => {
		expect(EmailRenderContextSchema.safeParse({ appName: "A", appUrl: "not a url" }).success).toBe(false);
		expect(EmailCtaSchema.parse({ label: "Go", href: "https://a.test" })).toStrictEqual({ label: "Go", href: "https://a.test" });
	});
});
