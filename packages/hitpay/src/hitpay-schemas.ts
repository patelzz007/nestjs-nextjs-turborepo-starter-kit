import { z } from "zod";

// HitPay's request and answer shapes, in HitPay's own field names (snake_case), so each one reads like its page in
// https://docs.hitpayapp.com/apis. Answers keep the fields the docs document and drop the rest; amounts stay as HitPay
// writes them (a decimal string, or a number in some payloads) — read them with `decimalToMinor` from
// `@kit/payment-gateway`.

/** An amount as HitPay writes it: `"10.00"` in most answers, `10` in a few. */
export const HitpayAmountSchema = z.union([z.string(), z.number()]);
const OptionalText = z.string().nullable().optional();

/** A page of a list: HitPay answers some lists bare and some as `{ data, meta }` with a cursor. */
export interface HitpayList<TItem> {
	readonly items: readonly TItem[];
	/** The cursor of the next page, or null on the last (and for lists HitPay does not page). */
	readonly nextCursor: string | null;
}

/**
 * The schema of a list of `item`: a bare array or a `{ data, meta: { next_cursor } }` page, both read as one shape.
 *
 * **How to use:** `hitpayListOf(HitpayChargeSchema)` as an operation's answer schema.
 * **Where to use:** every HitPay list operation.
 * **Design:** SRP — one normalisation of HitPay's two list shapes (DRY across operations); generic over the item.
 */
export function hitpayListOf<TItem extends z.ZodType>(item: TItem): z.ZodType<HitpayList<z.output<TItem>>> {
	return z.union([
		z.array(item).transform((items: z.output<TItem>[]): HitpayList<z.output<TItem>> => ({ items, nextCursor: null })),
		z
			.object({ data: z.array(item), meta: z.object({ next_cursor: z.string().nullable().optional() }).optional() })
			.transform((page): HitpayList<z.output<TItem>> => ({ items: page.data, nextCursor: page.meta?.next_cursor ?? null })),
	]);
}

// ---- Payment requests ------------------------------------------------------------------------------------------

/** One charge: a payment against a payment request (or an invoice, POS sale, …). */
export const HitpayChargeSchema = z.object({
	id: z.string().min(1),
	status: z.string(),
	amount: HitpayAmountSchema.optional(),
	currency: z.string().optional(),
	refunded_amount: HitpayAmountSchema.nullable().optional(),
	payment_request_id: OptionalText,
	payment_type: OptionalText,
	created_at: OptionalText,
	updated_at: OptionalText,
});
export type HitpayCharge = z.output<typeof HitpayChargeSchema>;

/** A payment request: HitPay's hosted checkout. */
export const HitpayPaymentRequestSchema = z.object({
	id: z.string().min(1),
	status: z.string(),
	url: z.url().optional(),
	amount: HitpayAmountSchema.optional(),
	currency: z.string().optional(),
	reference_number: OptionalText,
	purpose: OptionalText,
	email: OptionalText,
	name: OptionalText,
	phone: OptionalText,
	redirect_url: OptionalText,
	expiry_date: OptionalText,
	payment_methods: z.array(z.string()).optional(),
	created_at: OptionalText,
	updated_at: OptionalText,
	payments: z.array(HitpayChargeSchema).nullable().optional(),
});
export type HitpayPaymentRequest = z.output<typeof HitpayPaymentRequestSchema>;

/** What a payment request is opened (or updated) with; `amount` is a decimal string (`minorToDecimal`). */
export const HitpayPaymentRequestInputSchema = z.object({
	amount: z.string(),
	currency: z.string(),
	payment_methods: z.array(z.string()).optional(),
	email: z.string().optional(),
	name: z.string().optional(),
	phone: z.string().optional(),
	purpose: z.string().optional(),
	reference_number: z.string().optional(),
	redirect_url: z.string().optional(),
	/** Deprecated by HitPay in favour of the dashboard's webhook endpoints; kept because the API still takes it. */
	webhook: z.string().optional(),
	allow_repeated_payments: z.boolean().optional(),
	expiry_date: z.string().optional(),
	expires_after: z.string().optional(),
	send_email: z.boolean().optional(),
	send_sms: z.boolean().optional(),
	generate_qr: z.boolean().optional(),
	wifi_terminal_id: z.string().optional(),
	staff_id: z.string().optional(),
	location_id: z.string().optional(),
	business_location_id: z.string().optional(),
	address: z
		.object({ line1: z.string().optional(), line2: z.string().optional(), city: z.string(), state: z.string(), country: z.string(), postal_code: z.string() })
		.optional(),
});
export type HitpayPaymentRequestInput = z.input<typeof HitpayPaymentRequestInputSchema>;

/** The filters of the payment request list. */
export const HitpayPaymentRequestQuerySchema = z.object({
	per_page: z.number().int().positive().optional(),
	current_page: z.number().int().positive().optional(),
	search: z.string().optional(),
	is_default: z.boolean().optional(),
});
export type HitpayPaymentRequestQuery = z.input<typeof HitpayPaymentRequestQuerySchema>;

// ---- Charges and payment attempts ----------------------------------------------------------------------------

/** The filters of the charge list (cursor paging). */
export const HitpayChargeQuerySchema = z.object({
	per_page: z.number().int().positive().optional(),
	cursor: z.string().optional(),
	keywords: z.string().optional(),
	status: z.string().optional(),
	"location_ids[]": z.array(z.string()).optional(),
	"user_ids[]": z.array(z.string()).optional(),
});
export type HitpayChargeQuery = z.input<typeof HitpayChargeQuerySchema>;

/** One attempt to pay a charge, a declined card included, with its failure reason. */
export const HitpayPaymentAttemptSchema = z.object({
	id: z.string().min(1),
	status: z.string(),
	amount: HitpayAmountSchema.optional(),
	currency: z.string().optional(),
	payment_method: OptionalText,
	failure: z.object({ code: OptionalText, message: OptionalText }).nullable().optional(),
	created_at: OptionalText,
});
export type HitpayPaymentAttempt = z.output<typeof HitpayPaymentAttemptSchema>;

/** The filters of a charge's payment attempts. */
export const HitpayPaymentAttemptQuerySchema = z.object({ status: z.string().optional(), payment_method: z.string().optional() });
export type HitpayPaymentAttemptQuery = z.input<typeof HitpayPaymentAttemptQuerySchema>;

// ---- Refunds -----------------------------------------------------------------------------------------------------

/** A refund of (part of) a charge. */
export const HitpayRefundSchema = z.object({
	id: z.string().min(1),
	status: z.string(),
	payment_id: OptionalText,
	amount_refunded: HitpayAmountSchema.optional(),
	total_amount: HitpayAmountSchema.optional(),
	currency: z.string().optional(),
	payment_method: OptionalText,
	refunded_at: OptionalText,
	created_at: OptionalText,
});
export type HitpayRefund = z.output<typeof HitpayRefundSchema>;

/** What a refund is made with: the charge (`payment_id`) and a decimal amount. */
export const HitpayRefundInputSchema = z.object({
	payment_id: z.string().min(1),
	amount: z.string(),
	webhook: z.string().optional(),
	send_email: z.boolean().optional(),
	email: z.string().optional(),
});
export type HitpayRefundInput = z.input<typeof HitpayRefundInputSchema>;

// ---- Balances and payouts ----------------------------------------------------------------------------------------

/** One currency's balance, split by state. */
export const HitpayBalanceSchema = z.object({
	currency: z.string(),
	wallets: z.object({ available: HitpayAmountSchema, deposit: HitpayAmountSchema, pending: HitpayAmountSchema, reserve: HitpayAmountSchema }),
});
export type HitpayBalance = z.output<typeof HitpayBalanceSchema>;

/** One movement of a balance. */
export const HitpayBalanceTransactionSchema = z.object({
	id: z.string().min(1),
	amount: HitpayAmountSchema.optional(),
	currency: z.string().optional(),
	type: OptionalText,
	description: OptionalText,
	created_at: OptionalText,
});
export type HitpayBalanceTransaction = z.output<typeof HitpayBalanceTransactionSchema>;

/** Cursor paging with a creation window: balance transactions and payouts. */
export const HitpayWindowQuerySchema = z.object({
	created_at_from: z.string().optional(),
	created_at_to: z.string().optional(),
	cursor: z.string().optional(),
	per_page: z.number().int().positive().optional(),
	status: z.string().optional(),
});
export type HitpayWindowQuery = z.input<typeof HitpayWindowQuerySchema>;

/** A payout of the HitPay balance to the linked bank account. */
export const HitpayPayoutSchema = z.object({
	id: z.string().min(1),
	status: z.string(),
	amount: HitpayAmountSchema.optional(),
	currency: z.string().optional(),
	created_at: OptionalText,
	paid_at: OptionalText,
});
export type HitpayPayout = z.output<typeof HitpayPayoutSchema>;

// ---- Recurring billing -------------------------------------------------------------------------------------------

/** How often a plan or a billing charges. */
export const HitpayCycleSchema = z.enum(["weekly", "monthly", "yearly", "custom"]);
/** The unit of a custom cycle. */
export const HitpayCycleFrequencySchema = z.enum(["day", "week", "month", "year"]);

/** A subscription plan: a template recurring billings are created from. */
export const HitpaySubscriptionPlanSchema = z.object({
	id: z.string().min(1),
	name: z.string(),
	description: OptionalText,
	cycle: z.string(),
	currency: z.string().optional(),
	amount: HitpayAmountSchema.optional(),
	reference: OptionalText,
	created_at: OptionalText,
	updated_at: OptionalText,
});
export type HitpaySubscriptionPlan = z.output<typeof HitpaySubscriptionPlanSchema>;

/** What a subscription plan is created (or updated) with. */
export const HitpaySubscriptionPlanInputSchema = z.object({
	name: z.string().min(1),
	description: z.string().optional(),
	cycle: HitpayCycleSchema,
	cycle_frequency: HitpayCycleFrequencySchema.optional(),
	cycle_repeat: z.number().int().positive().optional(),
	currency: z.string().optional(),
	amount: z.string(),
	reference: z.string().optional(),
	redirect_url: z.string().optional(),
	start_date_method: z.enum(["sign_up_date", "customer_select_date", "fixed_date"]).optional(),
	fixed_date: z.number().int().optional(),
	times_to_be_charged: z.number().int().positive().optional(),
});
export type HitpaySubscriptionPlanInput = z.input<typeof HitpaySubscriptionPlanInputSchema>;

/** A recurring billing: a customer's subscription, or a saved card to charge later (no plan). */
export const HitpayRecurringBillingSchema = z.object({
	id: z.string().min(1),
	status: z.string(),
	customer_email: OptionalText,
	customer_name: OptionalText,
	name: OptionalText,
	description: OptionalText,
	amount: HitpayAmountSchema.nullable().optional(),
	currency: z.string().optional(),
	cycle: OptionalText,
	reference: OptionalText,
	url: z.string().optional(),
	payment_methods: z.array(z.string()).optional(),
	payment_method: z
		.object({ card: z.object({ brand: OptionalText, last4: OptionalText }).nullable().optional() })
		.nullable()
		.optional(),
	created_at: OptionalText,
	updated_at: OptionalText,
});
export type HitpayRecurringBilling = z.output<typeof HitpayRecurringBillingSchema>;

/** What a recurring billing is created with: from a plan, or (no plan, `save_card`) a card to charge later. */
export const HitpayRecurringBillingInputSchema = z.object({
	plan_id: z.string().nullable().optional(),
	customer_email: z.string().min(1),
	customer_name: z.string().optional(),
	start_date: z.string().optional(),
	start_date_method: z.enum(["sign_up_date", "no_initial_charge"]).optional(),
	name: z.string().optional(),
	description: z.string().optional(),
	amount: z.string().optional(),
	currency: z.string().optional(),
	cycle: HitpayCycleSchema.optional(),
	cycle_repeat: z.number().int().positive().optional(),
	cycle_frequency: HitpayCycleFrequencySchema.optional(),
	times_to_be_charged: z.number().int().positive().optional(),
	redirect_url: z.string().optional(),
	reference: z.string().optional(),
	payment_methods: z.array(z.string()).optional(),
	save_card: z.boolean().optional(),
	save_payment_method: z.boolean().optional(),
	send_email: z.boolean().optional(),
});
export type HitpayRecurringBillingInput = z.input<typeof HitpayRecurringBillingInputSchema>;

/** What an existing recurring billing may change (effective from the next cycle). */
export const HitpayRecurringBillingUpdateSchema = HitpayRecurringBillingInputSchema.partial();
export type HitpayRecurringBillingUpdate = z.input<typeof HitpayRecurringBillingUpdateSchema>;

/** The filters of the recurring billing list. */
export const HitpayRecurringBillingQuerySchema = z.object({
	customer_email: z.string().optional(),
	reference: z.string().optional(),
	business_recurring_plans_id: z.string().optional(),
	status: z.string().optional(),
});
export type HitpayRecurringBillingQuery = z.input<typeof HitpayRecurringBillingQuerySchema>;

/** What a saved card is charged with. */
export const HitpaySavedCardChargeInputSchema = z.object({ amount: z.string(), currency: z.string() });
export type HitpaySavedCardChargeInput = z.input<typeof HitpaySavedCardChargeInputSchema>;

/** The answer to a saved-card charge. */
export const HitpaySavedCardChargeSchema = z.object({
	payment_id: z.string().min(1),
	recurring_billing_id: z.string(),
	amount: HitpayAmountSchema,
	currency: z.string(),
	status: z.string(),
});
export type HitpaySavedCardCharge = z.output<typeof HitpaySavedCardChargeSchema>;

// ---- Webhook endpoints -----------------------------------------------------------------------------------------

/** A registered webhook endpoint and the events it receives. */
export const HitpayWebhookEndpointSchema = z.object({
	id: z.string().min(1),
	business_id: z.string().optional(),
	name: z.string(),
	url: z.string(),
	event_types: z.array(z.string()),
	created_at: OptionalText,
	updated_at: OptionalText,
});
export type HitpayWebhookEndpoint = z.output<typeof HitpayWebhookEndpointSchema>;

/** What a webhook endpoint is registered (or updated) with. */
export const HitpayWebhookEndpointInputSchema = z.object({ name: z.string().min(1), url: z.string().min(1), event_types: z.array(z.string()).min(1) });
export type HitpayWebhookEndpointInput = z.input<typeof HitpayWebhookEndpointInputSchema>;
