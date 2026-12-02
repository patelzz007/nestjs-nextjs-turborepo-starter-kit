import { epochMs, type EmailRenderContext } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { AccountLockedEmailTemplate } from "../account-locked-email.template";
import { NotificationEmailTemplate } from "../notification-email.template";
import { PasswordResetEmailTemplate } from "../password-reset-email.template";
import { VerificationEmailTemplate } from "../verification-email.template";

const CONTEXT: EmailRenderContext = { appName: "Acme Inc", appUrl: "https://app.example.com", supportEmail: "support@example.com" };
const RESET_HOURS = 2;

describe("account email wording", () => {
	it("says a lock that ends within the minute lasts one minute, in the singular", () => {
		const template = new AccountLockedEmailTemplate({ to: "a@b.com", lockedUntil: epochMs(Date.now() + 1) });

		expect(template.renderHtml(CONTEXT)).toContain("Locked for 1 minute<");
		expect(template.renderText(CONTEXT)).toContain("Locked for 1 minute.");
	});

	it("counts a reset link's lifetime in hours, plural above one", () => {
		const template = new PasswordResetEmailTemplate({ to: "a@b.com", resetToken: "tok", expiresInHours: RESET_HOURS });

		expect(template.renderHtml(CONTEXT)).toContain("2 hours");
		expect(template.renderText(CONTEXT)).toContain("This link expires in 2 hours.");
	});

	it("points the verification link at the app the account signed up on", () => {
		const template = new VerificationEmailTemplate({ ...VerificationEmailTemplate.sampleProps, appUrl: "https://merchant.example.com" });

		expect(template.getCta(CONTEXT)?.href).toMatch(/^https:\/\/merchant\.example\.com\//u);
	});

	it("attaches nothing when the file's address is missing", () => {
		const template = new NotificationEmailTemplate({ ...NotificationEmailTemplate.sampleProps, attachmentName: "statement.pdf", attachmentUrl: undefined });

		expect(template.attachmentSources()).toStrictEqual([]);
	});
});
