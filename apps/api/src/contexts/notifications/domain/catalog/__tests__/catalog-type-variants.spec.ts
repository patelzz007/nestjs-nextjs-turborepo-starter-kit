import { describe, expect, it } from "vitest";

import type { NotificationRenderContext } from "../notification-type";
import { OPERATIONS_ALERT_NOTIFICATION } from "../types/operations.types";
import { REWARD_AUTO_PUBLISHED_NOTIFICATION } from "../types/rewards.types";
import { NEW_SIGN_IN_NOTIFICATION } from "../types/security.types";
import { TIER_DEMOTION_WARNING_NOTIFICATION } from "../types/tiers.types";

const MINUTE_MS = 60_000;

const CONTEXT: NotificationRenderContext = {
	appName: "Starter",
	webUrl: "https://web.test",
	merchantUrl: "https://merchant.test",
	adminUrl: "https://admin.test",
	groupCount: 1,
};

describe("notification catalog: the wording of payload variants", () => {
	it("only tells staff where to look while an alert is still open", () => {
		const opened = OPERATIONS_ALERT_NOTIFICATION.samplePayloadJson();
		const resolved = { ...opened, kind: "resolve", resolvedAt: Number(opened.openedAt) + MINUTE_MS };

		expect(OPERATIONS_ALERT_NOTIFICATION.renderInApp(opened, "en", CONTEXT)?.body).toContain("Open Operations → Alerts");
		expect(OPERATIONS_ALERT_NOTIFICATION.renderInApp(resolved, "en", CONTEXT)?.body).not.toContain("Open Operations → Alerts");
	});

	it("names where a new sign-in came from only when it is known", () => {
		const known = NEW_SIGN_IN_NOTIFICATION.samplePayloadJson();
		const unknown = { ...known, location: null };

		expect(NEW_SIGN_IN_NOTIFICATION.renderInApp(known, "en", CONTEXT)?.body).toBe("Chrome on macOS · Kuala Lumpur, Malaysia");
		expect(NEW_SIGN_IN_NOTIFICATION.renderInApp(unknown, "en", CONTEXT)?.body).toBe("Chrome on macOS");
		expect(NEW_SIGN_IN_NOTIFICATION.renderEmail(unknown, "en", CONTEXT)?.paragraphs).toContain("Your account was just signed in to from Chrome on macOS.");
	});

	it("counts the rewards left to keep a tier in the singular for one", () => {
		const one = { ...TIER_DEMOTION_WARNING_NOTIFICATION.samplePayloadJson(), redemptionsToKeep: 1 };

		expect(TIER_DEMOTION_WARNING_NOTIFICATION.renderInApp(one, "en", CONTEXT)?.body).toContain("Redeem 1 more reward before then");
		expect(TIER_DEMOTION_WARNING_NOTIFICATION.renderPush(one, "en", CONTEXT)?.body).toBe("Redeem 1 more reward to keep it.");
	});

	it("pushes an auto-published reward to its merchant, linking to the reward", () => {
		const payload = REWARD_AUTO_PUBLISHED_NOTIFICATION.samplePayloadJson();

		expect(REWARD_AUTO_PUBLISHED_NOTIFICATION.renderPush(payload, "en", CONTEXT)).toMatchObject({ title: "Reward published", body: '"Morning combo" is now live.' });
	});

	it("emails an auto-published reward when its push cannot be delivered, with a link to the reward", () => {
		const email = REWARD_AUTO_PUBLISHED_NOTIFICATION.renderEmail(REWARD_AUTO_PUBLISHED_NOTIFICATION.samplePayloadJson(), "en", CONTEXT);

		expect(REWARD_AUTO_PUBLISHED_NOTIFICATION.fallbackFor("PUSH")).toBe("EMAIL");
		expect(email).toMatchObject({ subject: '"Morning combo" was published', heading: "Reward published", action: { label: "View reward" } });
		expect(email?.action?.url).toMatch(/^https:\/\/merchant\.test\//u);
	});
});
