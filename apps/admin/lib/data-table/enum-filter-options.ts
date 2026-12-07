// ============================================
// lib/data-table/enum-filter-options.ts - table filter options from a shared enum
// ============================================
// A filter's options are the shared zod enum's `options`, each labelled from a
// `Record<Value, string>` — the compiler then rejects a label table that
// misses a value, so adding a status to the enum can never leave a filter
// silently without it (the KYB filter once lacked ACTION_REQUIRED).

import type {
	AdminUserStatus,
	AuditAuthMethod,
	AuditHttpMethod,
	AuditOutcome,
	AuditTrailEntryKind,
	DataChangeActorKind,
	DataChangeOperation,
	DeviceType,
	EmailLogStatus,
	IpAddressScope,
	KybStatus,
	MerchantTenantStatus,
	ReceivedWebhookOutcome,
	ReceivedWebhookProvider,
	ReceivedWebhookVerification,
	SignupReferralStatus,
	TenantAppealStatus,
	TenantLifecycleState,
} from "@workspace/shared";

/** One option of a data-table select filter. */
export interface EnumFilterOption<TValue extends string> {
	readonly value: TValue;
	readonly label: string;
}

/** `values` (a shared enum's `Schema.options`) in their order, labelled from `labels`. */
export function enumFilterOptions<TValue extends string>(values: readonly TValue[], labels: Readonly<Record<TValue, string>>): EnumFilterOption<TValue>[] {
	return values.map((value) => ({ value, label: labels[value] }));
}

export const KYB_STATUS_LABELS: Readonly<Record<KybStatus, string>> = {
	PENDING: "Pending",
	APPROVED: "Approved",
	REJECTED: "Rejected",
	ACTION_REQUIRED: "Action required",
};

/** A tenant's full lifecycle state (the merchant page's lifecycle card). */
export const TENANT_LIFECYCLE_STATE_LABELS: Readonly<Record<TenantLifecycleState, string>> = {
	PROVISIONING: "Provisioning",
	ACTIVE: "Active",
	RESTRICTED: "Restricted",
	SUSPENDED: "Suspended",
	BANNED: "Banned",
	PENDING_DELETION: "Pending deletion",
	DELETED: "Deleted",
};

/** A suspension appeal's review state. */
export const TENANT_APPEAL_STATUS_LABELS: Readonly<Record<TenantAppealStatus, string>> = {
	PENDING: "Waiting for review",
	ACCEPTED: "Accepted",
	REJECTED: "Rejected",
};

export const MERCHANT_TENANT_STATUS_LABELS: Readonly<Record<MerchantTenantStatus, string>> = {
	ONBOARDING: "Onboarding",
	ACTIVE: "Active",
	SUSPENDED: "Suspended",
	BANNED: "Banned",
};

export const ADMIN_USER_STATUS_LABELS: Readonly<Record<AdminUserStatus, string>> = {
	active: "Active",
	inactive: "Inactive",
	locked: "Locked",
	banned: "Banned",
};

/** ADR 035 labels: the signup-referral state, never the account-status labels. */
export const SIGNUP_REFERRAL_STATUS_LABELS: Readonly<Record<SignupReferralStatus, string>> = {
	not_redeemed: "Not redeemed",
	redeemed: "Redeemed",
};

/** Profile and table copy for a user with no signup referral. */
export const NO_SIGNUP_REFERRAL_LABEL = "None";

export const EMAIL_LOG_STATUS_LABELS: Readonly<Record<EmailLogStatus, string>> = {
	pending: "Pending",
	sent: "Sent",
	delivered: "Delivered",
	bounced: "Bounced",
	complained: "Complained",
	failed: "Failed",
};

export const AUDIT_OUTCOME_LABELS: Readonly<Record<AuditOutcome, string>> = {
	SUCCEEDED: "Succeeded",
	FAILED: "Failed",
};

export const AUDIT_HTTP_METHOD_LABELS: Readonly<Record<AuditHttpMethod, string>> = {
	POST: "POST (create / action)",
	PUT: "PUT (replace)",
	PATCH: "PATCH (update)",
	DELETE: "DELETE (delete)",
	GET: "GET (read)",
	HEAD: "HEAD (headers only)",
	OPTIONS: "OPTIONS (preflight)",
};

export const AUDIT_AUTH_METHOD_LABELS: Readonly<Record<AuditAuthMethod, string>> = {
	SESSION_COOKIE: "Session cookie",
	BEARER_TOKEN: "Bearer token",
	REFRESH_COOKIE: "Refresh cookie",
	REFRESH_BODY: "Refresh token (body)",
	API_KEY: "API key",
};

export const DEVICE_TYPE_LABELS: Readonly<Record<DeviceType, string>> = {
	DESKTOP: "Desktop",
	MOBILE: "Mobile",
	TABLET: "Tablet",
	BOT: "Bot",
	UNKNOWN: "Unknown / script",
};

export const IP_ADDRESS_SCOPE_LABELS: Readonly<Record<IpAddressScope, string>> = {
	PUBLIC: "Public",
	PRIVATE: "Private network",
	LOOPBACK: "Loopback",
	LINK_LOCAL: "Link-local",
	SHARED: "Carrier NAT",
	DOCUMENTATION: "Documentation range",
	MULTICAST: "Multicast",
	RESERVED: "Reserved",
};

export const DATA_CHANGE_OPERATION_LABELS: Readonly<Record<DataChangeOperation, string>> = {
	INSERT: "Insert",
	UPDATE: "Update",
	DELETE: "Delete",
	TRUNCATE: "Truncate",
};

/** Who a row change is attributed to (ADR 051). */
export const DATA_CHANGE_ACTOR_KIND_LABELS: Readonly<Record<DataChangeActorKind, string>> = {
	USER: "User",
	API_KEY: "API key",
	SYSTEM: "System job",
	UNATTRIBUTED: "Unattributed",
};

/** The two kinds of audit log entry (ADR 051). */
export const AUDIT_TRAIL_KIND_LABELS: Readonly<Record<AuditTrailEntryKind, string>> = {
	REQUEST: "HTTP requests",
	BACKGROUND: "Background & direct writes",
};

/** Who sent a received webhook (ADR 081). */
export const RECEIVED_WEBHOOK_PROVIDER_LABELS: Readonly<Record<ReceivedWebhookProvider, string>> = {
	GITHUB: "GitHub",
	RESEND: "Resend",
	BILLPLZ: "Billplz",
	CHIP: "CHIP",
	HITPAY: "HitPay",
	FAKE_PAYMENTS: "Fake payment gateway",
	TWILIO: "Twilio",
	NOTION: "Notion",
};

/** What a received webhook came to (ADR 081). */
export const RECEIVED_WEBHOOK_OUTCOME_LABELS: Readonly<Record<ReceivedWebhookOutcome, string>> = {
	PROCESSING: "Processing",
	RECORDED: "Recorded",
	DUPLICATE: "Duplicate",
	IGNORED: "Ignored",
	REJECTED: "Rejected",
	FAILED: "Failed",
};

/** What a received webhook's signature check said (ADR 081). */
export const RECEIVED_WEBHOOK_VERIFICATION_LABELS: Readonly<Record<ReceivedWebhookVerification, string>> = {
	VALID: "Valid signature",
	INVALID: "Invalid signature",
	MISSING: "No signature",
	NOT_CONFIGURED: "Not configured",
};
