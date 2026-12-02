// TEST-ONLY notification types for shapes the catalog has none of today: a sensitive push (its content must
// never reach a lock screen) and an email with no button. Services take their types injected, so these sit
// beside the real catalog in a test.
import type { JsonObject } from "@workspace/shared";
import { z } from "zod";

import { findNotificationType, NOTIFICATION_CATALOG } from "../../../domain/catalog/notification-catalog";
import { defineNotificationType, type NotificationType, type TypedNotificationType } from "../../../domain/catalog/notification-type";

const WordPayloadSchema = z.object({ word: z.string() }).strict();
type WordPayload = z.output<typeof WordPayloadSchema>;

/** A sensitive push that groups under one key and links nowhere. */
export const SECRET_PUSH_NOTIFICATION: TypedNotificationType<WordPayload> = defineNotificationType({
	key: "test.secret-push",
	description: "A secret sent by push",
	category: "SECURITY",
	surfaces: ["CUSTOMER"],
	channels: ["PUSH"],
	urgency: "immediate",
	sensitive: true,
	allowsContactRecipient: false,
	digestible: false,
	grouping: { key: (): string => "secrets", windowMs: 60_000 },
	payloadSchema: WordPayloadSchema,
	toJson: (payload: WordPayload): JsonObject => ({ ...payload }),
	samplePayload: { word: "swordfish" },
	renderers: { en: { push: (payload) => ({ title: "Your secret", body: payload.word, link: null }) } },
});

/** An in-app notice whose email has no button, which may also go to a bare email address. */
export const PLAIN_EMAIL_NOTIFICATION: TypedNotificationType<WordPayload> = defineNotificationType({
	key: "test.plain-email",
	description: "An email without a button",
	category: "ACCOUNT",
	surfaces: ["CUSTOMER"],
	channels: ["IN_APP", "EMAIL"],
	urgency: "normal",
	sensitive: false,
	allowsContactRecipient: true,
	digestible: false,
	grouping: null,
	payloadSchema: WordPayloadSchema,
	toJson: (payload: WordPayload): JsonObject => ({ ...payload }),
	samplePayload: { word: "hello" },
	renderers: {
		en: {
			inApp: (payload) => ({ title: "Plain", body: payload.word, link: null, icon: null }),
			email: (payload) => ({ subject: "Plain", eyebrow: "Account", heading: "Plain", paragraphs: [payload.word], action: null }),
		},
	},
});

/** A sensitive type shown in the inbox channel (its content must never be kept there). */
export const SENSITIVE_INBOX_NOTIFICATION: TypedNotificationType<WordPayload> = defineNotificationType({
	key: "test.sensitive-inbox",
	description: "A sensitive notice that names the inbox",
	category: "SECURITY",
	surfaces: ["CUSTOMER"],
	channels: ["IN_APP"],
	urgency: "immediate",
	sensitive: true,
	allowsContactRecipient: false,
	digestible: false,
	grouping: null,
	payloadSchema: WordPayloadSchema,
	toJson: (payload: WordPayload): JsonObject => ({ ...payload }),
	samplePayload: { word: "secret" },
	renderers: { en: { inApp: (payload) => ({ title: "Secret", body: payload.word, link: null, icon: null }) } },
});

/** Names the inbox and email but renders neither (and may go to a bare address). */
export const BARE_NOTIFICATION: TypedNotificationType<WordPayload> = defineNotificationType({
	key: "test.bare",
	description: "A type with no renderers",
	category: "ACCOUNT",
	categoryOverridable: true,
	surfaces: ["CUSTOMER"],
	channels: ["IN_APP", "EMAIL"],
	urgency: "immediate",
	sensitive: false,
	allowsContactRecipient: true,
	digestible: false,
	grouping: null,
	payloadSchema: WordPayloadSchema,
	toJson: (payload: WordPayload): JsonObject => ({ ...payload }),
	samplePayload: { word: "bare" },
	renderers: { en: {} },
});

/** A normal-urgency SMS, so quiet hours hold it. */
export const NIGHTLY_SMS_NOTIFICATION: TypedNotificationType<WordPayload> = defineNotificationType({
	key: "test.nightly-sms",
	description: "An SMS that waits for the morning",
	category: "ACCOUNT",
	surfaces: ["CUSTOMER"],
	channels: ["SMS"],
	urgency: "normal",
	sensitive: false,
	allowsContactRecipient: false,
	digestible: false,
	grouping: null,
	payloadSchema: WordPayloadSchema,
	toJson: (payload: WordPayload): JsonObject => ({ ...payload }),
	samplePayload: { word: "morning" },
	renderers: { en: { sms: (payload) => ({ text: payload.word }) } },
});

export const TEST_NOTIFICATION_TYPES: readonly NotificationType[] = [
	SECRET_PUSH_NOTIFICATION,
	PLAIN_EMAIL_NOTIFICATION,
	SENSITIVE_INBOX_NOTIFICATION,
	BARE_NOTIFICATION,
	NIGHTLY_SMS_NOTIFICATION,
];

/** The real catalog plus the test types. */
export const CATALOG_WITH_TEST_TYPES: readonly NotificationType[] = [...NOTIFICATION_CATALOG, ...TEST_NOTIFICATION_TYPES];

/** `findNotificationType`, knowing the test types too. */
export function findTypeWithTestTypes(typeKey: string): NotificationType | null {
	return TEST_NOTIFICATION_TYPES.find((type: NotificationType): boolean => type.key === typeKey) ?? findNotificationType(typeKey);
}
