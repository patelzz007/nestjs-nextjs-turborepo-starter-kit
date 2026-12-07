import { z } from "zod";

// Resend's request and answer shapes in Resend's own field names (snake_case), after
// https://resend.com/docs/api-reference (read 2026-12-04). Answers keep the documented fields products use and drop the
// rest.

const OptionalText = z.string().nullable().optional();
/** One address or several. */
const Addresses = z.union([z.string(), z.array(z.string())]);

// ---- Shared shapes -----------------------------------------------------------------------------------------------

/** The answer of most creates and actions: the object's id. */
export const ResendIdSchema = z.object({ id: z.string().min(1), object: z.string().optional() });
export type ResendId = z.output<typeof ResendIdSchema>;

/** The answer of a delete. */
export const ResendDeletedSchema = z.object({ id: z.string().optional(), object: z.string().optional(), deleted: z.boolean() });
export type ResendDeleted = z.output<typeof ResendDeletedSchema>;

/** A page of a Resend list. */
export interface ResendList<TItem> {
	readonly items: readonly TItem[];
	readonly hasMore: boolean;
}

/**
 * The schema of a Resend list of `item` (`{ object: "list", has_more, data }`), read as one shape.
 *
 * **How to use:** `resendListOf(ResendDomainSchema)` as an operation's answer schema.
 * **Where to use:** every Resend list operation.
 * **Design:** SRP — one list shape for every list (DRY); generic over the item.
 */
export function resendListOf<TItem extends z.ZodType>(item: TItem): z.ZodType<ResendList<z.output<TItem>>> {
	return z
		.object({ data: z.array(item), has_more: z.boolean().optional() })
		.transform((page): ResendList<z.output<TItem>> => ({ items: page.data, hasMore: page.has_more ?? false }));
}

/** Cursor paging: `limit` (1–100), `after` or `before` an id. */
export const ResendPageQuerySchema = z.object({ limit: z.number().int().positive().max(100).optional(), after: z.string().optional(), before: z.string().optional() });
export type ResendPageQuery = z.input<typeof ResendPageQuerySchema>;

// ---- Emails ------------------------------------------------------------------------------------------------------

/** A file sent inside an email: its content (base64) or a URL Resend fetches. */
export const ResendAttachmentInputSchema = z.object({
	filename: z.string().optional(),
	content: z.string().optional(),
	path: z.string().optional(),
	content_type: z.string().optional(),
	content_id: z.string().optional(),
});

/** What an email is sent with. */
export const ResendSendEmailInputSchema = z.object({
	from: z.string().min(1),
	to: Addresses,
	subject: z.string().min(1),
	html: z.string().optional(),
	text: z.string().optional(),
	cc: Addresses.optional(),
	bcc: Addresses.optional(),
	reply_to: Addresses.optional(),
	scheduled_at: z.string().optional(),
	headers: z.record(z.string(), z.string()).optional(),
	attachments: z.array(ResendAttachmentInputSchema).optional(),
	tags: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
	template: z.object({ id: z.string(), variables: z.record(z.string(), z.union([z.string(), z.number()])).optional() }).optional(),
	topic_id: z.string().optional(),
});
export type ResendSendEmailInput = z.input<typeof ResendSendEmailInputSchema>;

/** The answer to a batch send: one id per email, in order. */
export const ResendBatchSchema = z.object({ data: z.array(ResendIdSchema) });
export type ResendBatch = z.output<typeof ResendBatchSchema>;

/** A sent (or scheduled) email. */
export const ResendEmailSchema = z.object({
	id: z.string().min(1),
	object: z.string().optional(),
	from: z.string().optional(),
	to: z.array(z.string()).optional(),
	subject: z.string().optional(),
	created_at: OptionalText,
	scheduled_at: OptionalText,
	last_event: OptionalText,
	html: OptionalText,
	text: OptionalText,
});
export type ResendEmail = z.output<typeof ResendEmailSchema>;

/** A received email (inbound routing). */
export const ResendReceivedEmailSchema = z.object({
	id: z.string().min(1),
	from: OptionalText,
	to: z.array(z.string()).optional(),
	subject: OptionalText,
	created_at: OptionalText,
	html: OptionalText,
	text: OptionalText,
});
export type ResendReceivedEmail = z.output<typeof ResendReceivedEmailSchema>;

/** The filters of received emails. */
export const ResendReceivedQuerySchema = ResendPageQuerySchema.extend({ to: z.string().optional() });
export type ResendReceivedQuery = z.input<typeof ResendReceivedQuerySchema>;

/** An attachment of a sent or received email, with a short-lived download URL. */
export const ResendEmailAttachmentSchema = z.object({
	id: z.string().min(1),
	filename: OptionalText,
	content_type: OptionalText,
	size: z.number().int().optional(),
	download_url: OptionalText,
	expires_at: OptionalText,
});
export type ResendEmailAttachment = z.output<typeof ResendEmailAttachmentSchema>;

// ---- Domains and API keys ----------------------------------------------------------------------------------------

/** A DNS record a domain needs. */
export const ResendDnsRecordSchema = z.object({
	record: z.string(),
	name: z.string(),
	type: z.string(),
	value: z.string(),
	status: z.string().optional(),
	ttl: z.string().optional(),
	priority: z.number().int().optional(),
});

/** A sending domain and its verification state. */
export const ResendDomainSchema = z.object({
	id: z.string().min(1),
	name: z.string(),
	status: z.string().optional(),
	region: z.string().optional(),
	created_at: OptionalText,
	records: z.array(ResendDnsRecordSchema).optional(),
});
export type ResendDomain = z.output<typeof ResendDomainSchema>;

/** What a domain is added with. */
export const ResendDomainInputSchema = z.object({ name: z.string().min(1), region: z.string().optional(), custom_return_path: z.string().optional() });
export type ResendDomainInput = z.input<typeof ResendDomainInputSchema>;

/** What a domain's tracking and TLS settings change to. */
export const ResendDomainUpdateSchema = z.object({
	click_tracking: z.boolean().optional(),
	open_tracking: z.boolean().optional(),
	tls: z.enum(["opportunistic", "enforced"]).optional(),
});
export type ResendDomainUpdate = z.input<typeof ResendDomainUpdateSchema>;

/** An API key (its token is answered once, at creation). */
export const ResendApiKeySchema = z.object({ id: z.string().min(1), name: OptionalText, token: z.string().optional(), created_at: OptionalText });
export type ResendApiKey = z.output<typeof ResendApiKeySchema>;

/** What an API key is created with. */
export const ResendApiKeyInputSchema = z.object({
	name: z.string().min(1),
	permission: z.enum(["full_access", "sending_access"]).optional(),
	domain_id: z.string().optional(),
});
export type ResendApiKeyInput = z.input<typeof ResendApiKeyInputSchema>;

// ---- Contacts, segments and topics -------------------------------------------------------------------------------

/** A contact (a marketing recipient). */
export const ResendContactSchema = z.object({
	id: z.string().min(1),
	email: z.string(),
	first_name: OptionalText,
	last_name: OptionalText,
	unsubscribed: z.boolean().optional(),
	created_at: OptionalText,
});
export type ResendContact = z.output<typeof ResendContactSchema>;

/** What a contact is created with. */
export const ResendContactInputSchema = z.object({
	email: z.string().min(1),
	first_name: z.string().optional(),
	last_name: z.string().optional(),
	unsubscribed: z.boolean().optional(),
});
export type ResendContactInput = z.input<typeof ResendContactInputSchema>;

/** What a contact may change. */
export const ResendContactUpdateSchema = ResendContactInputSchema.partial();
export type ResendContactUpdate = z.input<typeof ResendContactUpdateSchema>;

/** A segment of contacts. */
export const ResendSegmentSchema = z.object({ id: z.string().min(1), name: z.string(), created_at: OptionalText });
export type ResendSegment = z.output<typeof ResendSegmentSchema>;

/** A topic contacts opt in to or out of. */
export const ResendTopicSchema = z.object({
	id: z.string().min(1),
	name: z.string(),
	description: OptionalText,
	default_subscription: z.enum(["opt_in", "opt_out"]).optional(),
	created_at: OptionalText,
});
export type ResendTopic = z.output<typeof ResendTopicSchema>;

/** What a topic is created (or changed) with. */
export const ResendTopicInputSchema = z.object({
	name: z.string().min(1),
	description: z.string().optional(),
	default_subscription: z.enum(["opt_in", "opt_out"]).optional(),
});
export type ResendTopicInput = z.input<typeof ResendTopicInputSchema>;

/** A contact's choice for one topic. */
export const ResendContactTopicSchema = z.object({ id: z.string().min(1), name: OptionalText, subscription: z.enum(["opt_in", "opt_out"]) });
export type ResendContactTopic = z.output<typeof ResendContactTopicSchema>;

/** A contact's new choices for some topics. */
export const ResendContactTopicsUpdateSchema = z.array(z.object({ id: z.string().min(1), subscription: z.enum(["opt_in", "opt_out"]) }));
export type ResendContactTopicsUpdate = z.input<typeof ResendContactTopicsUpdateSchema>;

// ---- Broadcasts and templates ------------------------------------------------------------------------------------

/** A broadcast: one email to a segment. */
export const ResendBroadcastSchema = z.object({
	id: z.string().min(1),
	name: OptionalText,
	status: OptionalText,
	segment_id: OptionalText,
	from: OptionalText,
	subject: OptionalText,
	created_at: OptionalText,
	scheduled_at: OptionalText,
	sent_at: OptionalText,
});
export type ResendBroadcast = z.output<typeof ResendBroadcastSchema>;

/** What a broadcast is created with. */
export const ResendBroadcastInputSchema = z.object({
	segment_id: z.string().min(1),
	from: z.string().min(1),
	subject: z.string().min(1),
	html: z.string().optional(),
	text: z.string().optional(),
	name: z.string().optional(),
	reply_to: Addresses.optional(),
	topic_id: z.string().optional(),
});
export type ResendBroadcastInput = z.input<typeof ResendBroadcastInputSchema>;

/** What a draft broadcast may change. */
export const ResendBroadcastUpdateSchema = ResendBroadcastInputSchema.partial();
export type ResendBroadcastUpdate = z.input<typeof ResendBroadcastUpdateSchema>;

/** A template stored at Resend. */
export const ResendTemplateSchema = z.object({
	id: z.string().min(1),
	name: z.string(),
	alias: OptionalText,
	status: OptionalText,
	subject: OptionalText,
	created_at: OptionalText,
	updated_at: OptionalText,
	published_at: OptionalText,
});
export type ResendTemplate = z.output<typeof ResendTemplateSchema>;

/** What a template is created (or changed) with. */
export const ResendTemplateInputSchema = z.object({
	name: z.string().min(1),
	html: z.string().min(1),
	alias: z.string().optional(),
	subject: z.string().optional(),
	from: z.string().optional(),
	reply_to: Addresses.optional(),
	text: z.string().optional(),
	variables: z.array(z.object({ key: z.string().min(1), type: z.enum(["string", "number"]), fallback_value: z.union([z.string(), z.number()]).optional() })).optional(),
});
export type ResendTemplateInput = z.input<typeof ResendTemplateInputSchema>;

// ---- Suppressions and webhooks -----------------------------------------------------------------------------------

/** An address Resend will not send to. */
export const ResendSuppressionSchema = z.object({ id: z.string().optional(), email: z.string(), reason: OptionalText, created_at: OptionalText });
export type ResendSuppression = z.output<typeof ResendSuppressionSchema>;

/** A webhook endpoint and the events it receives (its signing secret is answered at creation and rotation). */
export const ResendWebhookSchema = z.object({
	id: z.string().min(1),
	endpoint: z.string().optional(),
	events: z.array(z.string()).optional(),
	status: OptionalText,
	signing_secret: z.string().optional(),
	created_at: OptionalText,
});
export type ResendWebhook = z.output<typeof ResendWebhookSchema>;

/** What a webhook endpoint is created with. */
export const ResendWebhookInputSchema = z.object({ endpoint: z.string().min(1), events: z.array(z.string()).min(1) });
export type ResendWebhookInput = z.input<typeof ResendWebhookInputSchema>;

/** What a webhook endpoint may change. */
export const ResendWebhookUpdateSchema = z.object({
	endpoint: z.string().optional(),
	events: z.array(z.string()).optional(),
	status: z.enum(["enabled", "disabled"]).optional(),
});
export type ResendWebhookUpdate = z.input<typeof ResendWebhookUpdateSchema>;

/** One event a webhook endpoint was sent. */
export const ResendWebhookDeliverySchema = z.object({ id: z.string().min(1), type: OptionalText, status: OptionalText, created_at: OptionalText });
export type ResendWebhookDelivery = z.output<typeof ResendWebhookDeliverySchema>;

/** One attempt to deliver a webhook event. */
export const ResendWebhookAttemptSchema = z.object({
	id: z.string().optional(),
	status: OptionalText,
	response_status_code: z.number().int().nullable().optional(),
	created_at: OptionalText,
});
export type ResendWebhookAttempt = z.output<typeof ResendWebhookAttemptSchema>;
