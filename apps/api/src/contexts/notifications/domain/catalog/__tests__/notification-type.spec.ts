import type { JsonObject } from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineNotificationType, NotificationPayloadError, type NotificationRenderContext } from "../notification-type";
import { REWARD_APPROVED_NOTIFICATION } from "../types/rewards.types";

const CONTEXT: NotificationRenderContext = {
	appName: "Starter",
	webUrl: "https://web.test",
	merchantUrl: "https://merchant.test",
	adminUrl: "https://admin.test",
	groupCount: 1,
};

const PayloadSchema = z.object({ name: z.string().min(1) }).strict();

/** A type delivered in the inbox and by push, falling back to email; it declares a renderer for every channel. */
const PROBE = defineNotificationType({
	key: "probe.event",
	description: "A probe",
	category: "ACCOUNT",
	surfaces: ["CUSTOMER"],
	channels: ["IN_APP", "PUSH"],
	urgency: "normal",
	sensitive: false,
	allowsContactRecipient: false,
	digestible: false,
	grouping: { key: (payload: z.output<typeof PayloadSchema>): string => payload.name, windowMs: 60_000 },
	fallback: { PUSH: "EMAIL" },
	payloadSchema: PayloadSchema,
	toJson: (payload: z.output<typeof PayloadSchema>): JsonObject => ({ ...payload }),
	samplePayload: { name: "Ada" },
	renderers: {
		en: {
			inApp: (payload) => ({ title: `Hello ${payload.name}`, body: "en", link: null, icon: null }),
			push: (payload) => ({ title: `Hello ${payload.name}`, body: "en", link: null }),
			email: (payload) => ({ subject: `Hello ${payload.name}`, eyebrow: "", heading: "", paragraphs: [], action: null }),
			sms: (payload) => ({ text: `Hello ${payload.name}` }),
		},
		fr: {
			inApp: (payload) => ({ title: `Bonjour ${payload.name}`, body: "fr", link: null, icon: null }),
		},
	},
});

describe("defineNotificationType", () => {
	it("renders its own channels", () => {
		expect(PROBE.renderInApp({ name: "Ada" }, "en", CONTEXT)?.title).toBe("Hello Ada");
		expect(PROBE.renderPush({ name: "Ada" }, "en", CONTEXT)?.title).toBe("Hello Ada");
	});

	it("renders the channel it falls back to, though that channel is not one of its own", () => {
		expect(PROBE.fallbackFor("PUSH")).toBe("EMAIL");
		expect(PROBE.renderEmail({ name: "Ada" }, "en", CONTEXT)?.subject).toBe("Hello Ada");
		// The catalog's real case (2026-11-22): a reward decision's push falls back to email.
		expect(REWARD_APPROVED_NOTIFICATION.channels).not.toContain("EMAIL");
		expect(REWARD_APPROVED_NOTIFICATION.renderEmail(REWARD_APPROVED_NOTIFICATION.samplePayloadJson(), "en", CONTEXT)?.heading).toBe("Reward approved");
	});

	it("renders nothing for a channel that is neither its own nor a fallback, even with a renderer", () => {
		expect(PROBE.renderSms({ name: "Ada" }, "en", CONTEXT)).toBeNull();
		expect(PROBE.fallbackFor("IN_APP")).toBeNull();
	});

	it("renders in the asked locale, and in English when that locale has no renderer for the channel", () => {
		expect(PROBE.renderInApp({ name: "Ada" }, "fr", CONTEXT)?.title).toBe("Bonjour Ada");
		expect(PROBE.renderInApp({ name: "Ada" }, "de", CONTEXT)?.title).toBe("Hello Ada");
		expect(PROBE.renderPush({ name: "Ada" }, "fr", CONTEXT)).toBeNull();
	});

	it("validates stored payloads, and refuses to render one that no longer parses", () => {
		expect(PROBE.isValidPayload({ name: "Ada" })).toBe(true);
		expect(PROBE.isValidPayload({ name: "" })).toBe(false);
		expect(() => PROBE.renderInApp({ name: "" }, "en", CONTEXT)).toThrow(NotificationPayloadError);
		expect(() => PROBE.renderInApp({ name: "" }, "en", CONTEXT)).toThrow('Notification payload for "probe.event" is invalid');
	});

	it("groups by its key and window, and has none when it does not group", () => {
		expect(PROBE.groupKey({ name: "Ada" })).toBe("Ada");
		expect(PROBE.groupingWindowMs).toBe(60_000);
		expect(REWARD_APPROVED_NOTIFICATION.groupKey(REWARD_APPROVED_NOTIFICATION.samplePayloadJson())).toBeNull();
		expect(REWARD_APPROVED_NOTIFICATION.groupingWindowMs).toBeNull();
	});

	it("renders nothing for its own channel when it declares no renderer for it", () => {
		const silent = defineNotificationType({ ...PROBE.declaration, key: "probe.silent", channels: ["IN_APP", "EMAIL", "SMS"], fallback: {}, renderers: { en: {} } });

		expect(silent.renderInApp({ name: "Ada" }, "en", CONTEXT)).toBeNull();
		expect(silent.renderEmail({ name: "Ada" }, "en", CONTEXT)).toBeNull();
		expect(silent.renderSms({ name: "Ada" }, "en", CONTEXT)).toBeNull();
		expect(silent.fallbackFor("SMS")).toBeNull();
	});

	it("renders nothing in the inbox, by email or by push when none of those is its channel", () => {
		const textOnly = defineNotificationType({ ...PROBE.declaration, key: "probe.text", channels: ["SMS"], fallback: {} });

		expect(textOnly.renderInApp({ name: "Ada" }, "en", CONTEXT)).toBeNull();
		expect(textOnly.renderEmail({ name: "Ada" }, "en", CONTEXT)).toBeNull();
		expect(textOnly.renderPush({ name: "Ada" }, "en", CONTEXT)).toBeNull();
		expect(textOnly.renderSms({ name: "Ada" }, "en", CONTEXT)?.text).toBe("Hello Ada");
	});

	it("serializes its sample payload, and is not category-overridable unless it says so", () => {
		expect(PROBE.samplePayloadJson()).toEqual({ name: "Ada" });
		expect(PROBE.categoryOverridable).toBe(false);
	});
});
