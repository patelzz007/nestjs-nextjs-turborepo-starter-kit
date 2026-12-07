import type { EmailRenderContext } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { MagicLinkEmailTemplate } from "../magic-link-email.template";

const CONTEXT: EmailRenderContext = { appName: "Acme Inc", appUrl: "https://app.example.com", supportEmail: "support@example.com" };
const TOKEN = MagicLinkEmailTemplate.sampleProps.token;

describe("MagicLinkEmailTemplate", () => {
	it("links to the sign-in page with the token, and shows the code for another device", () => {
		const template = new MagicLinkEmailTemplate(MagicLinkEmailTemplate.sampleProps);
		const href = `https://app.example.com/auth/magic-link?token=${TOKEN}`;

		expect(template.subject).toBe("Your sign-in link");
		expect(template.getCta(CONTEXT)).toEqual({ label: "Sign in", href });
		const html = template.renderHtml(CONTEXT);
		expect(html).toContain(href);
		expect(html).toContain("048213");
		expect(html).toContain("15 minutes");
		const text = template.renderText(CONTEXT);
		expect(text).toContain(href);
		expect(text).toContain("Or enter this code on the device you're signing in on: 048213");
		expect(template.getPreviewText(CONTEXT)).toBe("Sign in to Acme Inc — the link works once, for 15 minutes.");
	});

	it("opens the app that asked for the link, and says a one-minute lifetime in the singular", () => {
		const template = new MagicLinkEmailTemplate({ ...MagicLinkEmailTemplate.sampleProps, appUrl: "https://admin.example.com", expiresInMinutes: 1 });

		expect(template.getCta(CONTEXT)?.href).toBe(`https://admin.example.com/auth/magic-link?token=${TOKEN}`);
		expect(template.renderText(CONTEXT)).toContain("work once, for 1 minute.");
	});

	it("refuses props whose token or code is not the kit's shape", () => {
		expect(MagicLinkEmailTemplate.sampleProps.code).toMatch(/^\d{6}$/u);
		expect(new MagicLinkEmailTemplate(MagicLinkEmailTemplate.sampleProps).propsSchema.safeParse({ ...MagicLinkEmailTemplate.sampleProps, token: "short" }).success).toBe(
			false,
		);
	});
});
