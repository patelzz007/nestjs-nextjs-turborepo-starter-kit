// ============================================
// notifications/domain/policies/notification-rules.ts — this product's channel rules (ADR 070)
// ============================================
// The resolution order (lock → tenant override → platform preference → default) is `@kit/notifications`'s
// `ChannelPreferences`; what is locked, what starts on and what interrupts is decided here.

import { ChannelPreferences, type StoredChannelPreference } from "@kit/notifications";
import type { NotificationCategory, NotificationChannel } from "@workspace/shared";

/** One stored preference row of this product: `tenantKey` is `platform` or a tenant id. */
export type StoredPreference = StoredChannelPreference<NotificationCategory, NotificationChannel>;

/** Channels that buzz or text: quiet hours hold them back (an email waits in the inbox anyway). */
const INTERRUPTIVE_CHANNELS: readonly NotificationChannel[] = ["PUSH", "SMS"];

/**
 * Channels a category is always sent on, whatever the person's preferences say.
 *
 * **Design:** the product's lock table, an exhaustive switch over its categories (a new category must decide).
 *
 * **How to use:** `mandatoryChannels("SECURITY")` → `["IN_APP", "EMAIL"]`.
 *
 * **Where to use:** through {@link NOTIFICATION_CHANNEL_PREFERENCES}; directly only to list a type's locked channels.
 */
export function mandatoryChannels(category: NotificationCategory): readonly NotificationChannel[] {
	switch (category) {
		case "SECURITY":
			return ["IN_APP", "EMAIL"];
		// An outage reaches the people who run the platform at once: in the admin panel and on their phone.
		case "OPERATIONS":
			return ["IN_APP", "PUSH"];
		case "ACCOUNT":
		case "TRANSACTIONAL":
		case "PRODUCT":
		case "MARKETING":
			return [];
	}
}

/**
 * A new person's defaults: product updates in-app only, marketing nowhere (needs consent), the rest everywhere.
 *
 * **Design:** the product's default table, an exhaustive switch over its categories.
 *
 * **How to use:** `defaultChannelEnabled("PRODUCT", "EMAIL")` → `false`.
 *
 * **Where to use:** through {@link NOTIFICATION_CHANNEL_PREFERENCES}.
 */
export function defaultChannelEnabled(category: NotificationCategory, channel: NotificationChannel): boolean {
	switch (category) {
		case "MARKETING":
			return false;
		case "PRODUCT":
			return channel === "IN_APP";
		case "SECURITY":
		case "ACCOUNT":
		case "TRANSACTIONAL":
		case "OPERATIONS":
			return true;
	}
}

/** This product's channel preferences: the kit's resolution order over the tables above. */
export const NOTIFICATION_CHANNEL_PREFERENCES: ChannelPreferences<NotificationCategory, NotificationChannel> = new ChannelPreferences<
	NotificationCategory,
	NotificationChannel
>({
	mandatoryChannels,
	defaultEnabled: defaultChannelEnabled,
	interruptiveChannels: INTERRUPTIVE_CHANNELS,
});
