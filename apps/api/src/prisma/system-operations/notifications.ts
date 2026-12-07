import { runtime, tables, type SystemOperationGroup } from "./definition";

/** The notifications context's RLS-bypassing operations (ADR 070, 073): fan-out, delivery, inbox, preferences, email, broadcasts (A-11). */
export const NOTIFICATIONS_SYSTEM_OPERATIONS = {
	"email.log.write": runtime(
		"Record outbound email attempts, their send outcome and verified delivery-webhook events (bypass-only email tables)",
		tables("EmailLog", "EmailDeliveryEvent", "OutboxEvent"),
	),
	"notifications.email_log.list": runtime("Read the admin email-log list after the EMAIL permission check", tables("EmailLog")),
	"notifications.health.email_log": runtime("Readiness: the email log is reachable", tables("EmailLog")),
	"queue.email.send": runtime("BullMQ worker: send one queued email", tables("EmailLog", "EmailDeliveryEvent", "OutboxEvent")),
	"notifications.fan_out": runtime(
		"Turn one notification into its deliveries: preferences, consent, suppressions, devices, the inbox and email requests (ADR 070)",
		tables(
			"Notification",
			"NotificationDelivery",
			"InAppNotification",
			"NotificationPreference",
			"NotificationSchedule",
			"MarketingConsent",
			"NotificationSuppression",
			"PushDevice",
			"User",
			"Membership",
			"UserRole",
			"Role",
			"Tenant",
			"TenantCustomer",
			"TenantCustomerBan",
			"Broadcast",
			"StoredFile",
			"FileVariant",
			"EmailLog",
			"OutboxEvent",
		),
	),
	"notifications.deliver": runtime(
		"BullMQ worker: send one push or SMS delivery and record its outcome (ADR 070)",
		tables("Notification", "NotificationDelivery", "PushDevice", "InAppNotification", "User"),
	),
	"notifications.inbox": runtime(
		"A person's own inbox across surfaces: mark read, archive, a push tap, the unread count (ADR 070)",
		tables("InAppNotification", "NotificationDelivery", "PushDevice"),
	),
	"notifications.preferences": runtime(
		"A person's own preferences, quiet hours, consent, tenant links and push devices (ADR 070, 073); their platform roles say whether the operations alerts are theirs",
		tables("NotificationPreference", "NotificationSchedule", "MarketingConsent", "TenantCustomer", "Tenant", "PushDevice", "RefreshToken", "User", "UserRole", "Role"),
	),
	"notifications.maintenance": runtime(
		"Release held deliveries, send digests, sweep missed fan-outs, apply retention, revoke devices of ended sessions (ADR 070)",
		tables("Notification", "NotificationDelivery", "InAppNotification", "NotificationSchedule", "PushDevice", "RefreshToken", "User", "EmailLog", "OutboxEvent"),
	),
	"notifications.delivery_log": runtime(
		"Platform staff or a tenant's admins: read the delivery log; staff: retry a failed delivery (ADR 070)",
		tables("Notification", "NotificationDelivery"),
	),
	"notifications.suppressions": runtime("Platform staff: list and lift suppressions (ADR 070)", tables("NotificationSuppression")),
	"notifications.demo": runtime(
		"Development tool (pnpm --filter @workspace/api notifications:demo): find one person, read the seeded public files to attach, and request the demo notifications for them through notify() (ADR 070)",
		tables("FileVariant", "Notification", "StoredFile", "User"),
	),
	"notifications.webhook.twilio": runtime(
		"A verified Twilio status callback or STOP reply: delivery status and suppressions (ADR 070)",
		tables("NotificationDelivery", "NotificationSuppression"),
	),
	"notifications.unsubscribe": runtime(
		"A signed one-click unsubscribe link (RFC 8058): the preference, consent or suppression it names (ADR 070)",
		tables("NotificationPreference", "MarketingConsent", "NotificationSuppression", "Tenant"),
	),
	"notifications.legacy_inbox.migrate": runtime(
		"Hourly until empty: move RewardNotification rows into the unified inbox and soft-delete them (ADR 070)",
		tables("RewardNotification", "Notification", "InAppNotification"),
	),
	"broadcasts.write": runtime(
		"Tenant owners/managers or platform staff: write, schedule, approve and cancel broadcasts (ADR 073)",
		tables("Broadcast", "Tenant", "TenantRateLimitOverride", "NotificationDelivery", "BroadcastReport", "StoredFile", "FileVariant"),
	),
	"broadcasts.audience": runtime(
		"Count and resolve a broadcast's audience: tenant customers with consent, platform users (ADR 073)",
		tables("TenantCustomer", "MarketingConsent", "TenantCustomerBan", "Membership", "User", "Tenant", "UserRole", "Role", "RewardClaim", "RewardRedemption", "Reward"),
	),
	"broadcasts.send": runtime(
		"BullMQ worker: freeze a broadcast's audience and request one notification per recipient (ADR 073)",
		tables(
			"Broadcast",
			"Notification",
			"TenantCustomer",
			"MarketingConsent",
			"TenantCustomerBan",
			"Membership",
			"User",
			"Tenant",
			"UserRole",
			"Role",
			"RewardClaim",
			"RewardRedemption",
			"Reward",
			"StoredFile",
		),
	),
	"broadcasts.reports": runtime(
		"A recipient reports a broadcast; platform staff review reports and strikes (ADR 073)",
		tables("BroadcastReport", "Broadcast", "TenantBroadcastStrike", "Tenant", "InAppNotification"),
	),
} satisfies SystemOperationGroup;
