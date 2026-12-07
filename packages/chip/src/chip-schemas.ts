import { z } from "zod";

// CHIP's request and answer shapes in CHIP's own field names (snake_case), after the OpenAPI documents
// `chip-collect.yaml` and `chip-send.yaml` (read 2026-12-04). Collect amounts are integers in the smallest unit; Send
// amounts are decimal strings ("100.00"). Answers keep the documented fields the kit and products use and drop the rest.

const OptionalText = z.string().nullable().optional();
const OptionalInt = z.number().int().nullable().optional();

// ---- Collect: purchases --------------------------------------------------------------------------------------------

/** A product line of a purchase (`price` in the smallest unit; `quantity` as CHIP writes it, a decimal string). */
export const ChipProductSchema = z.object({
	name: z.string().min(1),
	price: z.number().int(),
	quantity: z.union([z.string(), z.number()]).optional(),
	discount: OptionalInt,
	tax_percent: z.union([z.string(), z.number()]).nullable().optional(),
	category: OptionalText,
});

/** A purchase's client details (the payer). */
export const ChipClientDetailsSchema = z.object({
	email: z.string().optional(),
	phone: OptionalText,
	full_name: OptionalText,
	personal_code: OptionalText,
	street_address: OptionalText,
	country: OptionalText,
	city: OptionalText,
	zip_code: OptionalText,
	state: OptionalText,
	legal_name: OptionalText,
	brand_name: OptionalText,
	registration_number: OptionalText,
	tax_number: OptionalText,
});

/** A purchase: CHIP's checkout, invoice and payment record. */
export const ChipPurchaseSchema = z.object({
	id: z.string().min(1),
	status: z.string(),
	reference: OptionalText,
	brand_id: z.string().optional(),
	client_id: OptionalText,
	checkout_url: z.url().nullable().optional(),
	invoice_url: OptionalText,
	direct_post_url: OptionalText,
	is_test: z.boolean().optional(),
	is_recurring_token: z.boolean().optional(),
	recurring_token: OptionalText,
	refundable_amount: OptionalInt,
	created_on: OptionalInt,
	updated_on: OptionalInt,
	client: ChipClientDetailsSchema.optional(),
	purchase: z.object({ currency: z.string().optional(), total: z.number().int(), products: z.array(ChipProductSchema).optional() }).optional(),
});
export type ChipPurchase = z.output<typeof ChipPurchaseSchema>;

/** What a purchase is created with: the brand, the payer, the products and where CHIP sends the payer and the news. */
export const ChipPurchaseInputSchema = z.object({
	brand_id: z.string().min(1),
	client: ChipClientDetailsSchema.extend({ email: z.string().min(1) }).optional(),
	client_id: z.string().optional(),
	purchase: z.object({
		currency: z.string().optional(),
		products: z.array(ChipProductSchema).min(1),
		language: z.string().optional(),
		notes: z.string().optional(),
		due_strict: z.boolean().optional(),
		email_message: z.string().optional(),
	}),
	reference: z.string().optional(),
	send_receipt: z.boolean().optional(),
	skip_capture: z.boolean().optional(),
	force_recurring: z.boolean().optional(),
	due: z.number().int().optional(),
	payment_method_whitelist: z.array(z.string()).optional(),
	success_redirect: z.string().optional(),
	failure_redirect: z.string().optional(),
	cancel_redirect: z.string().optional(),
	success_callback: z.string().optional(),
	creator_agent: z.string().optional(),
	platform: z.string().optional(),
	tags: z.array(z.string()).optional(),
});
export type ChipPurchaseInput = z.input<typeof ChipPurchaseInputSchema>;

/** A refund (or other money movement) record. */
export const ChipPaymentSchema = z.object({
	id: z.string().min(1),
	status: z.string().optional(),
	type: OptionalText,
	is_test: z.boolean().optional(),
	related_to: z.object({ id: z.string().optional(), type: OptionalText }).nullable().optional(),
	payment: z.object({ amount: OptionalInt, currency: OptionalText, payment_type: OptionalText }).nullable().optional(),
});
export type ChipPayment = z.output<typeof ChipPaymentSchema>;

/**
 * A refund's answer: the refund Payment, or (when the acquirer is slow) the purchase itself, in `pending_refund`.
 * Read `status` to tell them apart.
 */
export const ChipRefundAnswerSchema = z.object({ id: z.string().min(1), status: z.string().optional() });
export type ChipRefundAnswer = z.output<typeof ChipRefundAnswerSchema>;

// ---- Collect: payment methods --------------------------------------------------------------------------------------

/** The filters of the payment method list (`brand_id` and `currency` are required by CHIP). */
export const ChipPaymentMethodQuerySchema = z.object({
	brand_id: z.string().min(1),
	currency: z.string().min(1),
	country: z.string().optional(),
	recurring: z.boolean().optional(),
	skip_capture: z.boolean().optional(),
	preauthorization: z.boolean().optional(),
	language: z.string().optional(),
	amount: z.number().int().optional(),
});
export type ChipPaymentMethodQuery = z.input<typeof ChipPaymentMethodQuerySchema>;

/** The payment methods a brand may offer, and their display names. */
export const ChipPaymentMethodsSchema = z.object({
	available_payment_methods: z.array(z.string()),
	names: z.record(z.string(), z.string()).optional(),
	by_country: z.record(z.string(), z.array(z.string())).optional(),
	country_names: z.record(z.string(), z.string()).optional(),
});
export type ChipPaymentMethods = z.output<typeof ChipPaymentMethodsSchema>;

// ---- Collect: clients and recurring tokens -------------------------------------------------------------------------

/** A saved client (payer), for invoices and stored cards. */
export const ChipClientSchema = ChipClientDetailsSchema.extend({ id: z.string().min(1), created_on: OptionalInt, updated_on: OptionalInt });
export type ChipClient = z.output<typeof ChipClientSchema>;

/** What a client is created (or replaced, or patched) with. */
export const ChipClientInputSchema = ChipClientDetailsSchema;
export type ChipClientInput = z.input<typeof ChipClientInputSchema>;

/** A page of a CHIP list: `results`, with `next`/`previous` page URLs. */
export interface ChipPage<TItem> {
	readonly results: readonly TItem[];
	readonly next: string | null;
	readonly previous: string | null;
}

/**
 * The schema of a page of `item`.
 *
 * **How to use:** `chipPageOf(ChipClientSchema)` as an operation's answer schema.
 * **Where to use:** CHIP Collect list operations.
 * **Design:** SRP — one page shape for every list (DRY); generic over the item.
 */
export function chipPageOf<TItem extends z.ZodType>(item: TItem): z.ZodType<ChipPage<z.output<TItem>>> {
	return z
		.object({ results: z.array(item), next: z.string().nullable().optional(), previous: z.string().nullable().optional() })
		.transform((page): ChipPage<z.output<TItem>> => ({ results: page.results, next: page.next ?? null, previous: page.previous ?? null }));
}

/** A card (or other method) a client saved: the purchase id is the token. */
export const ChipRecurringTokenSchema = z.object({
	recurring_token: z.string().min(1),
	payment_method: OptionalText,
	description: OptionalText,
	type: OptionalText,
	created_on: OptionalInt,
});
export type ChipRecurringToken = z.output<typeof ChipRecurringTokenSchema>;

/** The list filter of clients. */
export const ChipClientQuerySchema = z.object({ q: z.string().optional() });
export type ChipClientQuery = z.input<typeof ChipClientQuerySchema>;

// ---- Collect: webhooks -----------------------------------------------------------------------------------------------

/** A webhook: CHIP posts the chosen events to `callback`, signed with this webhook's `public_key`. */
export const ChipWebhookSchema = z.object({
	id: z.string().min(1),
	title: z.string(),
	all_events: z.boolean().optional(),
	events: z.array(z.string()).optional(),
	callback: z.string(),
	public_key: OptionalText,
	created_on: OptionalInt,
	updated_on: OptionalInt,
});
export type ChipWebhook = z.output<typeof ChipWebhookSchema>;

/** What a webhook is created (or replaced, or patched) with. */
export const ChipWebhookInputSchema = z.object({
	title: z.string().min(1),
	callback: z.string().min(1),
	all_events: z.boolean().optional(),
	events: z.array(z.string()).optional(),
});
export type ChipWebhookInput = z.input<typeof ChipWebhookInputSchema>;

// ---- Collect: account --------------------------------------------------------------------------------------------

/** One currency's balance. */
export const ChipBalanceSchema = z.object({
	balance: z.number().optional(),
	available_balance: z.number().optional(),
	pending_outgoing: z.number().optional(),
	reserved: z.number().optional(),
});
/** Balances by currency code. */
export const ChipBalancesSchema = z.record(z.string(), ChipBalanceSchema);
export type ChipBalances = z.output<typeof ChipBalancesSchema>;

/** Turnover in and out, by currency code (each a JSON breakdown as CHIP reports it). */
export const ChipTurnoverSchema = z.object({ incoming: z.record(z.string(), z.json()).optional(), outgoing: z.record(z.string(), z.json()).optional() });
export type ChipTurnover = z.output<typeof ChipTurnoverSchema>;

/** The filters of balance and turnover reports (Unix seconds for `from`/`to`). */
export const ChipAccountQuerySchema = z.object({
	from: z.number().int().optional(),
	to: z.number().int().optional(),
	brand: z.string().optional(),
	currency: z.string().optional(),
	payment_method: z.string().optional(),
	country: z.string().optional(),
});
export type ChipAccountQuery = z.input<typeof ChipAccountQuerySchema>;

/** A company statement export (CSV or XLSX), built asynchronously. */
export const ChipCompanyStatementSchema = z.object({
	id: z.string().min(1),
	status: z.string(),
	type: OptionalText,
	format: OptionalText,
	timezone: OptionalText,
	is_test: z.boolean().optional(),
	download_url: OptionalText,
	began_on: OptionalInt,
	finished_on: OptionalInt,
	created_on: OptionalInt,
	updated_on: OptionalInt,
});
export type ChipCompanyStatement = z.output<typeof ChipCompanyStatementSchema>;

/** The filters a statement is built with. */
export const ChipStatementQuerySchema = z.object({
	from: z.number().int().optional(),
	to: z.number().int().optional(),
	paid_from: z.number().int().optional(),
	paid_to: z.number().int().optional(),
	updated_from: z.number().int().optional(),
	updated_to: z.number().int().optional(),
	brand_id: z.string().optional(),
	q: z.string().optional(),
});
export type ChipStatementQuery = z.input<typeof ChipStatementQuerySchema>;

// ---- Send ----------------------------------------------------------------------------------------------------------

/** Send's page shape: `results` and `meta.pagination`. */
export interface ChipSendPage<TItem> {
	readonly results: readonly TItem[];
	readonly nextPage: number | null;
	readonly totalCount: number | null;
}

/**
 * The schema of a CHIP Send page of `item`.
 *
 * **How to use:** `chipSendPageOf(ChipBankAccountSchema)`.
 * **Where to use:** CHIP Send list operations.
 * **Design:** SRP — one page shape for every Send list (DRY); generic over the item.
 */
export function chipSendPageOf<TItem extends z.ZodType>(item: TItem): z.ZodType<ChipSendPage<z.output<TItem>>> {
	return z
		.object({
			results: z.array(item),
			meta: z.object({ pagination: z.object({ next_page: z.number().int().nullable().optional(), total_count: z.number().int().optional() }).optional() }).optional(),
		})
		.transform((page): ChipSendPage<z.output<TItem>> => ({
			results: page.results,
			nextPage: page.meta?.pagination?.next_page ?? null,
			totalCount: page.meta?.pagination?.total_count ?? null,
		}));
}

/** The page filter of Send lists. */
export const ChipSendPageQuerySchema = z.object({ page: z.number().int().positive().optional(), per_page: z.number().int().positive().optional() });
export type ChipSendPageQuery = z.input<typeof ChipSendPageQuerySchema>;

/** Send's decimal amounts: `"100.00"` (`minorToDecimal`), answered as text or a number. */
const SendAmountSchema = z.union([z.string(), z.number()]);

/** A CHIP Send account and its balances. */
export const ChipSendAccountSchema = z.object({
	id: z.number().int(),
	status: z.string().optional(),
	currency: z.string().optional(),
	current_balance: SendAmountSchema.optional(),
	convertible_balance_from_statement: SendAmountSchema.optional(),
	send_fee: SendAmountSchema.optional(),
	send_fee_type: OptionalText,
});
export type ChipSendAccount = z.output<typeof ChipSendAccountSchema>;

/** A budget allocation (send limit): collection money converted into Send balance, after approval. */
export const ChipSendLimitSchema = z.object({
	id: z.number().int(),
	amount: SendAmountSchema,
	status: z.string(),
	currency: OptionalText,
	fee: SendAmountSchema.optional(),
	net_amount: SendAmountSchema.optional(),
	approvals_required: z.number().int().optional(),
	approvals_received: z.number().int().optional(),
	expiry_reason: OptionalText,
});
export type ChipSendLimit = z.output<typeof ChipSendLimitSchema>;

/** A recipient bank account (verified by CHIP before it can be paid). */
export const ChipBankAccountSchema = z.object({
	id: z.number().int(),
	status: z.string(),
	account_number: z.string(),
	bank_code: z.string(),
	name: z.string(),
	reference: OptionalText,
	group_id: OptionalInt,
	rejection_reason: OptionalText,
});
export type ChipBankAccount = z.output<typeof ChipBankAccountSchema>;

/** What a recipient bank account is registered with (`bank_code` is a SWIFT code, e.g. `MBBEMYKL`). */
export const ChipBankAccountInputSchema = z.object({
	account_number: z.string().min(1),
	bank_code: z.string().min(1),
	name: z.string().min(1),
	reference: z.string().optional(),
});
export type ChipBankAccountInput = z.input<typeof ChipBankAccountInputSchema>;

/** A send instruction: money sent to a recipient bank account. */
export const ChipSendInstructionSchema = z.object({
	id: z.number().int(),
	bank_account_id: z.number().int(),
	amount: SendAmountSchema,
	state: z.string(),
	email: z.string(),
	description: z.string(),
	reference: z.string(),
	send_recipient_receipt: z.boolean().optional(),
	receipt_url: OptionalText,
	slug: OptionalText,
	created_at: OptionalText,
	updated_at: OptionalText,
});
export type ChipSendInstruction = z.output<typeof ChipSendInstructionSchema>;

/** What money is sent with (`amount` a decimal string). */
export const ChipSendInstructionInputSchema = z.object({
	bank_account_id: z.number().int().positive(),
	amount: z.string().min(1),
	email: z.string().min(1),
	description: z.string().min(1).max(140),
	reference: z.string().min(1).max(40),
	send_recipient_receipt: z.boolean().optional(),
});
export type ChipSendInstructionInput = z.input<typeof ChipSendInstructionInputSchema>;

/** A group of company bank accounts. */
export const ChipSendGroupSchema = z.object({ id: z.number().int(), name: z.string(), created_at: OptionalText, updated_at: OptionalText });
export type ChipSendGroup = z.output<typeof ChipSendGroupSchema>;

/** A CHIP Send webhook: the events it receives and the key its deliveries are signed with (RSA-SHA512). */
export const ChipSendWebhookSchema = z.object({
	id: z.number().int(),
	name: z.string(),
	callback_url: z.string(),
	email: OptionalText,
	event_hooks: z.array(z.string()),
	public_key: OptionalText,
	created_at: OptionalText,
	updated_at: OptionalText,
});
export type ChipSendWebhook = z.output<typeof ChipSendWebhookSchema>;

/** What a CHIP Send webhook is created (or patched) with. */
export const ChipSendWebhookInputSchema = z.object({
	name: z.string().min(1),
	callback_url: z.string().min(1),
	email: z.string().optional(),
	event_hooks: z.array(z.string()).min(1),
});
export type ChipSendWebhookInput = z.input<typeof ChipSendWebhookInputSchema>;
