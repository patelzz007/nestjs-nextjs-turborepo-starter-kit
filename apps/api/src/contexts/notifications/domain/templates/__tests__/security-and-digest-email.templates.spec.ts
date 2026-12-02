import { EmailRenderContextSchema, epochMs } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotificationDigestEmailTemplate } from "../notification-digest-email.template";
import { SecurityAlertEmailTemplate } from "../security-alert-email.template";

const context = EmailRenderContextSchema.parse({ appName: "Acme Inc", appUrl: "https://app.example.com", supportEmail: "support@example.com" });
const NOW = 1_790_000_000_000;
const MINUTE = 60_000;

describe("SecurityAlertEmailTemplate", () => {
	beforeEach((): void => {
		vi.useFakeTimers({ now: NOW });
	});

	afterEach((): void => {
		vi.useRealTimers();
	});

	function alertSignedIn(agoMs: number | null): SecurityAlertEmailTemplate {
		return new SecurityAlertEmailTemplate({ to: "jamie@example.com", ...(agoMs === null ? {} : { signedInAt: epochMs(NOW - agoMs) }) });
	}

	it.each([
		[null, "recently"],
		[10_000, "just now"],
		[MINUTE, "1 minute ago"],
		[5 * MINUTE, "5 minutes ago"],
		[60 * MINUTE, "1 hour ago"],
		[180 * MINUTE, "3 hours ago"],
	])("says a sign-in %s ms ago happened %s", (agoMs: number | null, label: string) => {
		expect(alertSignedIn(agoMs).renderBodyText(context)).toContain(`account ${label}:`);
	});

	it("names the device and place when it knows them, and says so when it does not", () => {
		const known = new SecurityAlertEmailTemplate(SecurityAlertEmailTemplate.sampleProps);
		expect(known.renderBodyHtml(context)).toContain("Chrome on macOS");
		expect(known.renderBodyText(context)).toContain("- Location: Kuala Lumpur, MY");

		const unknown = alertSignedIn(null);
		expect(unknown.renderBodyHtml(context)).toContain("A device you may not recognize");
		expect(unknown.renderBodyHtml(context)).toContain("Unknown location");
		expect(unknown.renderBodyText(context)).toContain("- Device: unknown\n- Location: unknown");
		expect(unknown.getPreviewText(context)).toBe("We noticed a new sign-in to your Acme Inc account. Was it you?");
	});
});

describe("NotificationDigestEmailTemplate", () => {
	it("titles a daily digest and counts its updates", () => {
		const daily = new NotificationDigestEmailTemplate(NotificationDigestEmailTemplate.sampleProps);

		expect(daily.subject).toBe("Your daily summary");
		expect(daily.renderHtml(context)).toContain("2 updates for you");
		expect(daily.getPreviewText()).toBe("You earned a referrer reward · Referral successful");
		expect(daily.unsubscribeLinks()).toEqual({
			pageUrl: NotificationDigestEmailTemplate.sampleProps.unsubscribeUrl,
			oneClickUrl: NotificationDigestEmailTemplate.sampleProps.oneClickUnsubscribeUrl,
		});
	});

	it("titles a weekly digest of one update, without unsubscribe links when none were given", () => {
		const weekly = new NotificationDigestEmailTemplate({
			to: "jamie@example.com",
			period: "WEEKLY",
			itemTitles: ["Referral successful"],
			itemBodies: ["Jane redeemed."],
			itemLinks: [""],
		});

		expect(weekly.subject).toBe("Your weekly summary");
		expect(weekly.renderHtml(context)).toContain("1 update for you");
		expect(weekly.unsubscribeLinks()).toBeNull();
		expect(weekly.renderBodyHtml(context)).toContain("<strong");
	});

	it("writes an item with no body or link as its title alone", () => {
		const sparse = new NotificationDigestEmailTemplate({
			to: "jamie@example.com",
			period: "DAILY",
			itemTitles: ["First", "Second"],
			itemBodies: ["Only the first"],
			itemLinks: ["https://app.example.com/a"],
		});

		expect(sparse.renderBodyText(context)).toBe("First\nOnly the first\nhttps://app.example.com/a\n\nSecond");
		expect(sparse.renderBodyHtml(context)).toContain("Second");
	});
});
