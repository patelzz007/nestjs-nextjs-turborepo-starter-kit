// Every notification type in the catalog renders its own sample on every channel it declares, alone and grouped:
// a renderer that throws or writes an empty title is caught here, before a real notification hits it.
import { describe, expect, it } from "vitest";

import { findNotificationType, NOTIFICATION_CATALOG, notificationType, UnknownNotificationTypeError } from "../notification-catalog";
import type { NotificationRenderContext, NotificationType } from "../notification-type";

const SINGLE: NotificationRenderContext = {
	appName: "RewardHub",
	webUrl: "https://web.test",
	merchantUrl: "https://merchant.test",
	adminUrl: "https://admin.test",
	groupCount: 1,
};
const GROUPED: NotificationRenderContext = { ...SINGLE, groupCount: 3 };

describe("NOTIFICATION_CATALOG", () => {
	it.each(NOTIFICATION_CATALOG.map((type: NotificationType): [string, NotificationType] => [type.key, type]))(
		"renders %s on each of its channels",
		(_key: string, type: NotificationType) => {
			const payload = type.samplePayloadJson();
			for (const context of [SINGLE, GROUPED]) {
				if (type.channels.includes("IN_APP")) {
					expect(type.renderInApp(payload, "en", context)?.title.length).toBeGreaterThan(0);
				}
				if (type.channels.includes("PUSH")) {
					expect(type.renderPush(payload, "en", context)?.title.length).toBeGreaterThan(0);
				}
				if (type.channels.includes("EMAIL")) {
					expect(type.renderEmail(payload, "en", context)?.subject.length).toBeGreaterThan(0);
				}
				if (type.channels.includes("SMS")) {
					expect(type.renderSms(payload, "en", context)?.text.length).toBeGreaterThan(0);
				}
			}
		},
	);

	it("finds a type by its key, and names one it does not know", () => {
		const [first] = NOTIFICATION_CATALOG;
		expect(first).toBeDefined();
		if (first !== undefined) {
			expect(findNotificationType(first.key)).toBe(first);
			expect(notificationType(first.key)).toBe(first);
		}
		expect(findNotificationType("no.such.type")).toBeNull();
		expect(() => notificationType("no.such.type")).toThrow(UnknownNotificationTypeError);
	});
});
