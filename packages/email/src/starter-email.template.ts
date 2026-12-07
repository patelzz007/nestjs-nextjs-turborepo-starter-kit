import { z } from "zod";

import { BaseEmailTemplate } from "./base-email-template";
import type { EmailAccent, EmailCta, EmailRenderContext } from "./contracts/index";

/** The props of the starter email: who it goes to, their name, and the page the button opens. */
export const StarterEmailPropsSchema = z
	.object({
		to: z.email(),
		name: z.string().min(1),
		/** A path in the product (`/getting-started`), joined to the render context's `appUrl`. */
		actionPath: z.string().startsWith("/"),
	})
	.strict();
export type StarterEmailProps = z.output<typeof StarterEmailPropsSchema>;

/**
 * "Design your own template": a complete, working email to copy. It shows every part a template declares (key,
 * schema, subject, accent, eyebrow, heading, preview text, HTML and text bodies, a CTA) and uses most building blocks
 * (`paragraph`, `strong`, `steps`, `detailsCard`, `callout`, `note`), escaping every value it interpolates.
 *
 * **How to use:** copy this file into the product, rename the class and key, extend the product's own branded base
 * instead of `BaseEmailTemplate`, change the content, and register it. Render it with
 * `new StarterEmailTemplate(props).renderHtml(context)`.
 * **Where to use:** as the starting point of a new email; in the kit's README and tests as the reference example.
 * **Design:** Template Method — declares content only, the base renders the shell (OCP); SRP — one message.
 */
export class StarterEmailTemplate extends BaseEmailTemplate<StarterEmailProps> {
	public readonly key = "starter";
	public readonly propsSchema: z.ZodType<StarterEmailProps> = StarterEmailPropsSchema;
	public readonly subject = "Your account is ready";
	protected readonly accent: EmailAccent = "green";
	protected readonly eyebrow = "Getting started";
	protected readonly heading = "Welcome aboard";

	/**
	 * The inbox preview line.
	 *
	 * **How to use:** called by the base when it renders the preheader.
	 * **Where to use:** every template declares one.
	 * **Design:** SRP — one line of copy.
	 */
	public getPreviewText(context: EmailRenderContext): string {
		return `Three steps to get the most out of ${context.appName}.`;
	}

	/**
	 * The HTML body: a greeting, the steps, the account facts and a safety note.
	 *
	 * **How to use:** called by the base's `renderHtml`.
	 * **Where to use:** every template declares one.
	 * **Design:** SRP — content only; every interpolation goes through a building block that escapes it.
	 */
	public renderBodyHtml(context: EmailRenderContext): string {
		return [
			this.paragraph(`Hi ${this.strong(this.props.name)}, your ${this.escape(context.appName)} account is ready.`),
			this.steps([
				{ title: "Complete your profile", description: "Add a photo and your contact details." },
				{ title: "Invite your team", description: "Work together from day one." },
				{ title: "Turn on two-factor sign-in", description: "Keep your account safe." },
			]),
			this.detailsCard([{ label: "Signed up as", value: this.props.to }]),
			this.callout("Didn't sign up?", "Ignore this email; nothing happens until the account is used."),
			this.note(`Sent by ${this.escape(context.appName)}.`),
		].join("");
	}

	/**
	 * The plain-text twin of the body.
	 *
	 * **How to use:** called by the base's `renderText`.
	 * **Where to use:** every template declares one.
	 * **Design:** SRP — the same content, as text.
	 */
	public renderBodyText(context: EmailRenderContext): string {
		return [
			`Hi ${this.props.name}, your ${context.appName} account is ready.`,
			"",
			"1. Complete your profile",
			"2. Invite your team",
			"3. Turn on two-factor sign-in",
			"",
			`Signed up as: ${this.props.to}`,
			"Didn't sign up? Ignore this email.",
		].join("\n");
	}

	/**
	 * The button to the product's getting-started page.
	 *
	 * **How to use:** called by the base when it renders the CTA.
	 * **Where to use:** emails with one main action.
	 * **Design:** SRP — builds one absolute, encoded URL through `buildUrl`.
	 */
	public override getCta(context: EmailRenderContext): EmailCta {
		return { label: "Get started", href: this.buildUrl(context, this.props.actionPath, { source: "email" }) };
	}
}
