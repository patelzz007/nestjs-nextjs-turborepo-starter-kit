// ============================================
// notifications/infrastructure/channels/android-channel.ts — the Android channel of each kind of push (ADR 070)
// ============================================

import { NOTIFICATION_PUSH_CHANNEL_IDS, NotificationCategorySchema } from "@workspace/shared";

/**
 * The Android notification channel a kind of message is posted on (the app creates one per category), or null for a
 * kind the app does not know (FCM then uses the default channel). Given to `@kit/fcm`'s `FcmPushSender`.
 */
export function androidChannelIdOf(category: string): string | null {
	const known = NotificationCategorySchema.safeParse(category);
	return known.success ? NOTIFICATION_PUSH_CHANNEL_IDS[known.data] : null;
}
