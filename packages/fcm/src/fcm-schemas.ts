import { z } from "zod";

// FCM v1's message in its own field names (snake_case on the wire). One of `token`, `fid`, `topic` or `condition`
// names who receives it.

const JsonValue = z.json();

/** The notification every platform shows. */
const NotificationSchema = z.object({ title: z.string().optional(), body: z.string().optional(), image: z.string().optional() });

/** Android's notification options. */
const AndroidNotificationSchema = z.object({
	title: z.string().optional(),
	body: z.string().optional(),
	icon: z.string().optional(),
	color: z.string().optional(),
	sound: z.string().optional(),
	tag: z.string().optional(),
	click_action: z.string().optional(),
	channel_id: z.string().optional(),
	image: z.string().optional(),
	ticker: z.string().optional(),
	sticky: z.boolean().optional(),
	/** RFC 3339 (`2026-12-04T10:00:00.000Z`): the time the phone shows on it. */
	event_time: z.string().optional(),
	local_only: z.boolean().optional(),
	notification_priority: z.enum(["PRIORITY_UNSPECIFIED", "PRIORITY_MIN", "PRIORITY_LOW", "PRIORITY_DEFAULT", "PRIORITY_HIGH", "PRIORITY_MAX"]).optional(),
	default_sound: z.boolean().optional(),
	visibility: z.enum(["VISIBILITY_UNSPECIFIED", "PRIVATE", "PUBLIC", "SECRET"]).optional(),
	notification_count: z.number().int().optional(),
});

/** Android's delivery options. */
const AndroidConfigSchema = z.object({
	collapse_key: z.string().optional(),
	priority: z.enum(["NORMAL", "HIGH"]).optional(),
	/** A duration (`"3600s"`). */
	ttl: z.string().optional(),
	restricted_package_name: z.string().optional(),
	data: z.record(z.string(), z.string()).optional(),
	notification: AndroidNotificationSchema.optional(),
	direct_boot_ok: z.boolean().optional(),
});

/** One FCM message. */
export const FcmMessageSchema = z.object({
	token: z.string().optional(),
	/** A Firebase Installation ID: FCM's preferred address for an app install. */
	fid: z.string().optional(),
	topic: z.string().optional(),
	condition: z.string().optional(),
	data: z.record(z.string(), z.string()).optional(),
	notification: NotificationSchema.optional(),
	android: AndroidConfigSchema.optional(),
	/** APNs options passed through to iOS devices registered with FCM: `headers` and the raw `payload`. */
	apns: z.object({ headers: z.record(z.string(), z.string()).optional(), payload: z.record(z.string(), JsonValue).optional() }).optional(),
	/** Web push options: `headers`, `data`, the raw `notification`, and `fcm_options.link`. */
	webpush: z
		.object({
			headers: z.record(z.string(), z.string()).optional(),
			data: z.record(z.string(), z.string()).optional(),
			notification: z.record(z.string(), JsonValue).optional(),
			fcm_options: z.object({ link: z.string().optional() }).optional(),
		})
		.optional(),
	fcm_options: z.object({ analytics_label: z.string().optional() }).optional(),
});
export type FcmMessage = z.input<typeof FcmMessageSchema>;

/** FCM's answer to a send: the message's name (`projects/{project}/messages/{id}`). */
export const FcmSentSchema = z.object({ name: z.string().min(1) });
export type FcmSent = z.output<typeof FcmSentSchema>;
