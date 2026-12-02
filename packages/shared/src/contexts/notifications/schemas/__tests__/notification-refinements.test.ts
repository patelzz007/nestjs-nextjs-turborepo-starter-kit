// The cross-field rules of the notification inputs, and the rich-text walkers' guard against a block kind
// the schema doesn't know (data stored before a kind was removed, read without parsing).
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { BroadcastDraftSchema, TenantCustomerIdsParamSchema } from "../broadcasts";
import { isUndeliverableEmail } from "../email";
import { NotificationDigestEmailPropsSchema } from "../email-templates";
import { MarkNotificationsReadSchema, SetMarketingConsentSchema } from "../notifications";
import type { RichTextDocument } from "../rich-text";
import { imageFileIdsOf, withImageSources, withoutImageSources } from "../rich-text-images";

const TENANT_ID = "7f1c2a9e-3b4d-4e5f-8a6b-1c2d3e4f5a6b";
const OTHER_ID = "8f1c2a9e-3b4d-4e5f-8a6b-1c2d3e4f5a6b";

const DRAFT = {
	title: "Hello",
	body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] },
	audience: { kind: "tenant-customers" },
	channels: ["IN_APP"],
	category: "PRODUCT",
	sendMode: "INSTANT",
	sendAt: null,
	localSendAt: null,
};

describe("BroadcastDraftSchema", () => {
	it("pairs a local send time with the local-time mode only, and lists each channel once", () => {
		expect(BroadcastDraftSchema.safeParse(DRAFT).success).toBe(true);
		expect(BroadcastDraftSchema.safeParse({ ...DRAFT, sendMode: "RECIPIENT_LOCAL_TIME" }).success).toBe(false);
		expect(BroadcastDraftSchema.safeParse({ ...DRAFT, channels: ["IN_APP", "IN_APP"] }).success).toBe(false);
	});
});

describe("TenantCustomerIdsParamSchema", () => {
	it("splits a comma list of ids, dropping empty entries", () => {
		expect(TenantCustomerIdsParamSchema.parse(`${TENANT_ID},,${OTHER_ID}`)).toEqual([TENANT_ID, OTHER_ID]);
		expect(TenantCustomerIdsParamSchema.safeParse("nope").success).toBe(false);
	});
});

describe("NotificationDigestEmailPropsSchema", () => {
	const digest = { to: "a@example.com", period: "DAILY", itemTitles: ["One"], itemBodies: ["Body"], itemLinks: ["https://example.com"] };

	it("needs a body and a link for every title", () => {
		expect(NotificationDigestEmailPropsSchema.safeParse(digest).success).toBe(true);
		expect(NotificationDigestEmailPropsSchema.safeParse({ ...digest, itemBodies: ["Body", "Two"] }).success).toBe(false);
		expect(NotificationDigestEmailPropsSchema.safeParse({ ...digest, itemLinks: ["a", "b"] }).success).toBe(false);
	});
});

describe("MarkNotificationsReadSchema", () => {
	it("takes either ids or markAll", () => {
		expect(MarkNotificationsReadSchema.safeParse({ surface: "CUSTOMER", markAll: true }).success).toBe(true);
		expect(MarkNotificationsReadSchema.safeParse({ surface: "CUSTOMER", markAll: true, notificationIds: [TENANT_ID] }).success).toBe(false);
	});
});

describe("SetMarketingConsentSchema", () => {
	it("names a tenant for a tenant consent and none for a platform one", () => {
		const consent = { scope: "TENANT", tenantId: TENANT_ID, granted: true, wordingVersion: "v1", source: "SETTINGS" };
		expect(SetMarketingConsentSchema.safeParse(consent).success).toBe(true);
		expect(SetMarketingConsentSchema.safeParse({ ...consent, scope: "PLATFORM" }).success).toBe(false);
	});
});

describe("isUndeliverableEmail", () => {
	it("knows the reserved .invalid domain, in any case and padding", () => {
		expect(isUndeliverableEmail(" load-1@Example.INVALID ")).toBe(true);
		expect(isUndeliverableEmail("a@example.com")).toBe(false);
	});
});

describe("rich-text image walkers, unknown block", () => {
	// A stored body read without parsing: the walkers' exhaustiveness guard is the last line of defence.
	const unparsed = z.custom<RichTextDocument>(() => true).parse({ type: "doc", content: [{ type: "video" }] });

	it("refuses a block kind the schema doesn't know", () => {
		expect(() => imageFileIdsOf(unparsed)).toThrow();
		expect(() => withImageSources(unparsed, new Map())).toThrow();
		expect(() => withoutImageSources(unparsed)).toThrow();
	});
});
