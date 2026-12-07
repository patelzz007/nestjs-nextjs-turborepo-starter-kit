import { z } from "zod";

// Twilio's request and answer shapes in Twilio's own field names: requests are form fields (PascalCase), answers are
// JSON (snake_case). Answers keep the documented fields products use and drop the rest.

const OptionalText = z.string().nullable().optional();

/** A page of a Twilio list: the items, and the paging values of the next page (null on the last one). */
export interface TwilioList<TItem> {
	readonly items: readonly TItem[];
	/** Pass back as `PageToken` (with `Page`) to read the next page. */
	readonly nextPageToken: string | null;
	readonly nextPage: number | null;
}

/** The host relative `next_page_uri` values are resolved against (only their query is read). */
const PAGE_URI_BASE = "https://api.twilio.com";

/**
 * The paging values in a next-page link, or nulls on the last page.
 *
 * **Design:** SRP — one reading of Twilio's two link styles (relative URI, absolute URL).
 */
function nextPageOf(link: string | null | undefined): { readonly nextPageToken: string | null; readonly nextPage: number | null } {
	if (link === null || link === undefined) {
		return { nextPageToken: null, nextPage: null };
	}
	const query = new URL(link, PAGE_URI_BASE).searchParams;
	const page = query.get("Page");
	return { nextPageToken: query.get("PageToken"), nextPage: page === null ? null : Number(page) };
}

/**
 * A page read as the kit's list: the items, and the paging values of the link to the next page.
 *
 * **Design:** SRP — the one list reading every list schema below shares (DRY); generic over the item.
 */
function pageOf<TItem>(items: readonly TItem[], nextLink: string | null | undefined): TwilioList<TItem> {
	return { items, ...nextPageOf(nextLink) };
}

/** The `meta` of a v1-API list. */
const V1MetaSchema = z.object({ next_page_url: OptionalText });

/** Paging of a list: `PageSize` (1–1000), and the `Page` / `PageToken` of a previous answer. */
export const TwilioPageQuerySchema = z.object({
	PageSize: z.number().int().positive().max(1000).optional(),
	Page: z.number().int().nonnegative().optional(),
	PageToken: z.string().optional(),
});
export type TwilioPageQuery = z.input<typeof TwilioPageQuerySchema>;

// ---- Messages ----------------------------------------------------------------------------------------------------

/** What a message is sent with (`To`, and `From` or `MessagingServiceSid`; `Body`, `MediaUrl` or `ContentSid`). */
export const TwilioCreateMessageSchema = z.object({
	To: z.string().min(1),
	From: z.string().optional(),
	MessagingServiceSid: z.string().optional(),
	Body: z.string().optional(),
	MediaUrl: z.array(z.string()).optional(),
	ContentSid: z.string().optional(),
	ContentVariables: z.string().optional(),
	StatusCallback: z.string().optional(),
	ApplicationSid: z.string().optional(),
	MaxPrice: z.string().optional(),
	ProvideFeedback: z.boolean().optional(),
	Attempt: z.number().int().optional(),
	ValidityPeriod: z.number().int().optional(),
	ForceDelivery: z.boolean().optional(),
	SmartEncoded: z.boolean().optional(),
	PersistentAction: z.array(z.string()).optional(),
	TrafficType: z.string().optional(),
	ShortenUrls: z.boolean().optional(),
	ScheduleType: z.literal("fixed").optional(),
	SendAt: z.string().optional(),
	SendAsMms: z.boolean().optional(),
	MessageIntent: z.string().optional(),
	RiskCheck: z.enum(["enable", "disable"]).optional(),
	FallbackFrom: z.string().optional(),
	AddressRetention: z.enum(["retain", "obfuscate"]).optional(),
	ContentRetention: z.enum(["retain", "discard"]).optional(),
});
export type TwilioCreateMessage = z.input<typeof TwilioCreateMessageSchema>;

/** A message's change: redact its body (`Body: ""`) or cancel a scheduled one (`Status: "canceled"`). */
export const TwilioUpdateMessageSchema = z.object({ Body: z.string().optional(), Status: z.literal("canceled").optional() });
export type TwilioUpdateMessage = z.input<typeof TwilioUpdateMessageSchema>;

/** The filters of the message list. */
export const TwilioMessageQuerySchema = TwilioPageQuerySchema.extend({ To: z.string().optional(), From: z.string().optional(), DateSent: z.string().optional() });
export type TwilioMessageQuery = z.input<typeof TwilioMessageQuerySchema>;

/** A message, sent or received. */
export const TwilioMessageSchema = z.object({
	sid: z.string().min(1),
	status: z.string(),
	to: OptionalText,
	from: OptionalText,
	body: OptionalText,
	direction: OptionalText,
	num_segments: OptionalText,
	num_media: OptionalText,
	error_code: z.number().int().nullable().optional(),
	error_message: OptionalText,
	price: OptionalText,
	price_unit: OptionalText,
	messaging_service_sid: OptionalText,
	date_created: OptionalText,
	date_sent: OptionalText,
	date_updated: OptionalText,
});
export type TwilioMessage = z.output<typeof TwilioMessageSchema>;

/** A page of messages. */
export const TwilioMessageListSchema = z
	.object({ messages: z.array(TwilioMessageSchema), next_page_uri: OptionalText })
	.transform((page): TwilioList<TwilioMessage> => pageOf(page.messages, page.next_page_uri));

/** A media file of an MMS. */
export const TwilioMediaSchema = z.object({ sid: z.string().min(1), content_type: OptionalText, parent_sid: OptionalText, date_created: OptionalText, uri: OptionalText });
export type TwilioMedia = z.output<typeof TwilioMediaSchema>;

/** A page of a message's media. */
export const TwilioMediaListSchema = z
	.object({ media_list: z.array(TwilioMediaSchema), next_page_uri: OptionalText })
	.transform((page): TwilioList<TwilioMedia> => pageOf(page.media_list, page.next_page_uri));

// ---- Messaging Services ------------------------------------------------------------------------------------------

/** What a Messaging Service is created (or changed) with. */
export const TwilioMessagingServiceInputSchema = z.object({
	FriendlyName: z.string().min(1).optional(),
	StatusCallback: z.string().optional(),
	InboundRequestUrl: z.string().optional(),
	InboundMethod: z.enum(["GET", "POST"]).optional(),
	FallbackUrl: z.string().optional(),
	FallbackMethod: z.enum(["GET", "POST"]).optional(),
	StickySender: z.boolean().optional(),
	MmsConverter: z.boolean().optional(),
	SmartEncoding: z.boolean().optional(),
	ScanMessageContent: z.enum(["inherit", "enable", "disable"]).optional(),
	FallbackToLongCode: z.boolean().optional(),
	AreaCodeGeomatch: z.boolean().optional(),
	ValidityPeriod: z.number().int().optional(),
	SynchronousValidation: z.boolean().optional(),
	Usecase: z.string().optional(),
	UseInboundWebhookOnNumber: z.boolean().optional(),
});
export type TwilioMessagingServiceInput = z.input<typeof TwilioMessagingServiceInputSchema>;

/** A Messaging Service: a sender pool with its own callbacks and opt-out handling. */
export const TwilioMessagingServiceSchema = z.object({
	sid: z.string().min(1),
	friendly_name: OptionalText,
	status_callback: OptionalText,
	inbound_request_url: OptionalText,
	usecase: OptionalText,
	sticky_sender: z.boolean().nullable().optional(),
	date_created: OptionalText,
	date_updated: OptionalText,
});
export type TwilioMessagingService = z.output<typeof TwilioMessagingServiceSchema>;

/** A page of Messaging Services. */
export const TwilioMessagingServiceListSchema = z
	.object({ services: z.array(TwilioMessagingServiceSchema), meta: V1MetaSchema })
	.transform((page): TwilioList<TwilioMessagingService> => pageOf(page.services, page.meta.next_page_url));

/** What adds an owned phone number to a sender pool. */
export const TwilioServicePhoneNumberInputSchema = z.object({ PhoneNumberSid: z.string().min(1) });
export type TwilioServicePhoneNumberInput = z.input<typeof TwilioServicePhoneNumberInputSchema>;

/** A phone number in a Messaging Service's sender pool. */
export const TwilioServicePhoneNumberSchema = z.object({
	sid: z.string().min(1),
	phone_number: OptionalText,
	country_code: OptionalText,
	capabilities: z.array(z.string()).nullable().optional(),
	service_sid: OptionalText,
	date_created: OptionalText,
});
export type TwilioServicePhoneNumber = z.output<typeof TwilioServicePhoneNumberSchema>;

/** A page of a Messaging Service's phone numbers. */
export const TwilioServicePhoneNumberListSchema = z
	.object({ phone_numbers: z.array(TwilioServicePhoneNumberSchema), meta: V1MetaSchema })
	.transform((page): TwilioList<TwilioServicePhoneNumber> => pageOf(page.phone_numbers, page.meta.next_page_url));

// ---- Lookup ------------------------------------------------------------------------------------------------------

/** A phone number as Lookup reads it; the data packages asked for in `Fields` are kept as Twilio sends them. */
export const TwilioLookupSchema = z.object({
	phone_number: z.string(),
	valid: z.boolean().optional(),
	validation_errors: z.array(z.string()).nullable().optional(),
	country_code: OptionalText,
	calling_country_code: OptionalText,
	national_format: OptionalText,
	line_type_intelligence: z
		.object({
			type: OptionalText,
			carrier_name: OptionalText,
			mobile_country_code: OptionalText,
			mobile_network_code: OptionalText,
			error_code: z.number().int().nullable().optional(),
		})
		.loose()
		.nullable()
		.optional(),
	caller_name: z.object({ caller_name: OptionalText, caller_type: OptionalText }).loose().nullable().optional(),
	sms_pumping_risk: z.object({ sms_pumping_risk_score: z.number().nullable().optional(), carrier_risk_category: OptionalText }).loose().nullable().optional(),
});
export type TwilioLookup = z.output<typeof TwilioLookupSchema>;
