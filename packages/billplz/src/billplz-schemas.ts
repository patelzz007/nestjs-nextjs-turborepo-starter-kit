import { z } from "zod";

// Billplz's request and answer shapes, in Billplz's own field names (snake_case), so each one reads like its section of
// https://billplz.github.io/api_slate. Amounts are integers in sen everywhere. Answers keep the documented fields and
// drop the rest.

const OptionalText = z.string().nullable().optional();
/** Billplz pages lists 15 at a time: `page` (from 1) and an `active`/`inactive` status filter. */
export const BillplzPageQuerySchema = z.object({ page: z.number().int().positive().optional(), status: z.enum(["active", "inactive"]).optional() });
export type BillplzPageQuery = z.input<typeof BillplzPageQuerySchema>;

// ---- Collections ---------------------------------------------------------------------------------------------------

/** One recipient of a collection's split rule. */
export const BillplzSplitPaymentSchema = z.object({
	email: z.string(),
	fixed_cut: z.number().int().nullable().optional(),
	variable_cut: z.number().int().nullable().optional(),
	stack_order: z.number().int(),
});

/** A collection (v4): the group bills are created in, with up to two split recipients. */
export const BillplzCollectionSchema = z.object({
	id: z.string().min(1),
	title: z.string(),
	status: z.string().optional(),
	split_header: z.boolean().optional(),
	split_payments: z.array(BillplzSplitPaymentSchema).optional(),
	logo: z.object({ thumb_url: OptionalText, avatar_url: OptionalText }).nullable().optional(),
});
export type BillplzCollection = z.output<typeof BillplzCollectionSchema>;

/** What a collection (v4) is created with. */
export const BillplzCollectionInputSchema = z.object({
	title: z.string().min(1),
	split_header: z.boolean().optional(),
	split_payments: z.array(BillplzSplitPaymentSchema).optional(),
});
export type BillplzCollectionInput = z.input<typeof BillplzCollectionInputSchema>;

/** A page of collections. */
export const BillplzCollectionPageSchema = z.object({ collections: z.array(BillplzCollectionSchema), page: z.number().int().optional() });
export type BillplzCollectionPage = z.output<typeof BillplzCollectionPageSchema>;

/** An open collection (v4): a public payment form. */
export const BillplzOpenCollectionSchema = z.object({
	id: z.string().min(1),
	title: z.string(),
	description: OptionalText,
	amount: z.number().int().nullable().optional(),
	fixed_amount: z.boolean().optional(),
	fixed_quantity: z.boolean().optional(),
	payment_button: OptionalText,
	reference_1_label: OptionalText,
	reference_2_label: OptionalText,
	email_link: OptionalText,
	tax: z.number().int().nullable().optional(),
	url: OptionalText,
	status: z.string().optional(),
	redirect_uri: OptionalText,
	split_header: z.boolean().optional(),
	split_payments: z.array(BillplzSplitPaymentSchema).optional(),
});
export type BillplzOpenCollection = z.output<typeof BillplzOpenCollectionSchema>;

/** What an open collection (v4) is created with. */
export const BillplzOpenCollectionInputSchema = z.object({
	title: z.string().min(1),
	description: z.string().min(1),
	amount: z.number().int().positive().optional(),
	fixed_amount: z.boolean().optional(),
	fixed_quantity: z.boolean().optional(),
	payment_button: z.enum(["buy", "pay"]).optional(),
	reference_1_label: z.string().optional(),
	reference_2_label: z.string().optional(),
	email_link: z.string().optional(),
	tax: z.number().int().nonnegative().optional(),
	split_header: z.boolean().optional(),
	split_payments: z.array(BillplzSplitPaymentSchema).optional(),
	redirect_uri: z.string().optional(),
});
export type BillplzOpenCollectionInput = z.input<typeof BillplzOpenCollectionInputSchema>;

/** A page of open collections. */
export const BillplzOpenCollectionPageSchema = z.object({ open_collections: z.array(BillplzOpenCollectionSchema), page: z.number().int().optional() });
export type BillplzOpenCollectionPage = z.output<typeof BillplzOpenCollectionPageSchema>;

/** A collection's customer receipt setting: on, off, or following the account's global setting. */
export const BillplzReceiptDeliverySchema = z.object({ id: z.string(), customer_receipt_delivery: z.enum(["active", "inactive", "global"]) });
export type BillplzReceiptDelivery = z.output<typeof BillplzReceiptDeliverySchema>;

// ---- Bills and transactions ----------------------------------------------------------------------------------------

/** A bill: Billplz's checkout page and the payment it collects. */
export const BillplzBillSchema = z.object({
	id: z.string().min(1),
	collection_id: z.string().optional(),
	paid: z.boolean(),
	state: z.string(),
	amount: z.number().int(),
	paid_amount: z.number().int().optional(),
	due_at: OptionalText,
	email: OptionalText,
	mobile: OptionalText,
	name: OptionalText,
	url: z.url(),
	paid_at: OptionalText,
	description: OptionalText,
	reference_1_label: OptionalText,
	reference_1: OptionalText,
	reference_2_label: OptionalText,
	reference_2: OptionalText,
	redirect_url: OptionalText,
	callback_url: OptionalText,
});
export type BillplzBill = z.output<typeof BillplzBillSchema>;

/** What a bill is created with (`email` or `mobile` is required; `amount` in sen). */
export const BillplzBillInputSchema = z.object({
	collection_id: z.string().min(1),
	email: z.string().optional(),
	mobile: z.string().optional(),
	name: z.string().min(1),
	amount: z.number().int().positive(),
	callback_url: z.string().min(1),
	description: z.string().min(1),
	due_at: z.string().optional(),
	redirect_url: z.string().optional(),
	deliver: z.boolean().optional(),
	reference_1_label: z.string().optional(),
	reference_1: z.string().optional(),
	reference_2_label: z.string().optional(),
	reference_2: z.string().optional(),
});
export type BillplzBillInput = z.input<typeof BillplzBillInputSchema>;

/** One attempt to pay a bill. */
export const BillplzTransactionSchema = z.object({ id: z.string().min(1), status: z.string(), completed_at: OptionalText, payment_channel: OptionalText });
export type BillplzTransaction = z.output<typeof BillplzTransactionSchema>;

/** A page of a bill's transactions. */
export const BillplzTransactionPageSchema = z.object({ bill_id: z.string(), transactions: z.array(BillplzTransactionSchema), page: z.number().int().optional() });
export type BillplzTransactionPage = z.output<typeof BillplzTransactionPageSchema>;

/** The filters of a bill's transactions. */
export const BillplzTransactionQuerySchema = z.object({ page: z.number().int().positive().optional(), status: z.enum(["pending", "completed", "failed"]).optional() });
export type BillplzTransactionQuery = z.input<typeof BillplzTransactionQuerySchema>;

// ---- Payment methods, banks and gateways ---------------------------------------------------------------------------

/** A payment method a collection may enable. */
export const BillplzPaymentMethodSchema = z.object({ code: z.string(), name: z.string().optional(), active: z.boolean() });
/** A collection's payment methods. */
export const BillplzPaymentMethodListSchema = z.object({ payment_methods: z.array(BillplzPaymentMethodSchema) });
export type BillplzPaymentMethodList = z.output<typeof BillplzPaymentMethodListSchema>;

/** An FPX online-banking bank code and whether it is up. */
export const BillplzFpxBankListSchema = z.object({ banks: z.array(z.object({ name: z.string(), active: z.boolean() })) });
export type BillplzFpxBankList = z.output<typeof BillplzFpxBankListSchema>;

/** Every payment gateway code (`reference_1` of a direct-to-gateway bill) and whether it is up. */
export const BillplzPaymentGatewayListSchema = z.object({ payment_gateways: z.array(z.object({ code: z.string(), active: z.boolean(), category: OptionalText })) });
export type BillplzPaymentGatewayList = z.output<typeof BillplzPaymentGatewayListSchema>;

/** A company-registered account number's status: `verified`, `unverified` or `not found`. */
export const BillplzRegistrationSchema = z.object({ name: z.string() });
export type BillplzRegistration = z.output<typeof BillplzRegistrationSchema>;

/** The account's callback priority: 0.0 (highest, the default) to 10.0. */
export const BillplzWebhookRankSchema = z.object({ rank: z.number() });
export type BillplzWebhookRank = z.output<typeof BillplzWebhookRankSchema>;

// ---- Bank account direct verification ------------------------------------------------------------------------------

/**
 * Billplz's wire field saying a bank account belongs to a company rather than a person. It is the vendor's word, kept
 * as a string so the kit's own vocabulary stays "tenant" (ADR 062); read it as `account[BILLPLZ_COMPANY_ACCOUNT_FIELD]`.
 */
export const BILLPLZ_COMPANY_ACCOUNT_FIELD = "organization";

/** A payout recipient's bank account under direct verification. */
export const BillplzBankAccountSchema = z.object({
	name: z.string(),
	id_no: z.string(),
	acc_no: z.string(),
	code: z.string(),
	[BILLPLZ_COMPANY_ACCOUNT_FIELD]: z.boolean(),
	authorization_date: OptionalText,
	status: z.string(),
	processed_at: OptionalText,
	reject_desc: OptionalText,
});
export type BillplzBankAccount = z.output<typeof BillplzBankAccountSchema>;

/** Up to ten verified bank accounts. */
export const BillplzBankAccountListSchema = z.object({ bank_verification_services: z.array(BillplzBankAccountSchema) });
export type BillplzBankAccountList = z.output<typeof BillplzBankAccountListSchema>;

/** What a bank account is registered for verification with (`code` is a SWIFT-style bank code, e.g. `MBBEMYKL`). */
export const BillplzBankAccountInputSchema = z.object({
	name: z.string().min(1),
	id_no: z.string().min(1),
	acc_no: z.string().min(1),
	code: z.string().min(1),
	[BILLPLZ_COMPANY_ACCOUNT_FIELD]: z.boolean().optional(),
});
export type BillplzBankAccountInput = z.input<typeof BillplzBankAccountInputSchema>;

// ---- Payouts -------------------------------------------------------------------------------------------------------

/** A payout collection: the group payouts are made in. */
export const BillplzPayoutCollectionSchema = z.object({
	id: z.string().min(1),
	title: z.string(),
	mass_payment_instructions_count: z.number().int().optional(),
	paid_amount: z.number().int().optional(),
	status: z.string().optional(),
});
export type BillplzPayoutCollection = z.output<typeof BillplzPayoutCollectionSchema>;

/** A payout to a verified bank account (`total` in sen). */
export const BillplzPayoutSchema = z.object({
	id: z.string().min(1),
	mass_payment_instruction_collection_id: z.string(),
	bank_code: z.string(),
	bank_account_number: z.string(),
	identity_number: z.string(),
	name: z.string(),
	description: OptionalText,
	email: OptionalText,
	status: z.string(),
	notification: z.boolean().optional(),
	recipient_notification: z.boolean().optional(),
	total: z.number().int(),
	reference_id: OptionalText,
	callback_url: OptionalText,
});
export type BillplzPayout = z.output<typeof BillplzPayoutSchema>;

/** What a payout is made with. */
export const BillplzPayoutInputSchema = z.object({
	mass_payment_instruction_collection_id: z.string().min(1),
	bank_code: z.string().min(1),
	bank_account_number: z.string().min(1),
	identity_number: z.string().min(1),
	name: z.string().min(1),
	description: z.string().min(1),
	total: z.number().int().positive(),
	email: z.string().optional(),
	notification: z.boolean().optional(),
	recipient_notification: z.boolean().optional(),
	reference_id: z.string().optional(),
	callback_url: z.string().optional(),
});
export type BillplzPayoutInput = z.input<typeof BillplzPayoutInputSchema>;

// ---- Card tokenisation ---------------------------------------------------------------------------------------------

/** A tokenised card (Senangpay or OCBC vault): active once its 3-D Secure check passed. */
export const BillplzCardSchema = z.object({
	id: z.string().min(1),
	status: z.string(),
	token: OptionalText,
	card_number: OptionalText,
	provider: OptionalText,
	authentication_redirect_url: OptionalText,
});
export type BillplzCard = z.output<typeof BillplzCardSchema>;

/** What a Senangpay card token is created with; the holder enters the card on the 3-D Secure page. */
export const BillplzCardInputSchema = z.object({ name: z.string().min(1), email: z.string().min(1), phone: z.string().min(1), callback_url: z.string().min(1) });
export type BillplzCardInput = z.input<typeof BillplzCardInputSchema>;

/** What an OCBC card token is created with (the merchant collects the card under its own PCI DSS scope). */
export const BillplzOcbcCardInputSchema = z.object({
	card_number: z.string().min(1),
	expiry_month: z.string().length(2),
	expiry_year: z.string().length(2),
	cvv: z.string().min(3),
	callback_url: z.string().min(1),
});
export type BillplzOcbcCardInput = z.input<typeof BillplzOcbcCardInputSchema>;

/** The card and token a bill is charged or pre-authorised with. */
export const BillplzCardChargeInputSchema = z.object({ card_id: z.string().min(1), token: z.string().min(1) });
export type BillplzCardChargeInput = z.input<typeof BillplzCardChargeInputSchema>;

/** What a pre-authorisation is captured with. */
export const BillplzPreauthCaptureInputSchema = BillplzCardChargeInputSchema.extend({ preauth_id: z.string().min(1) });
export type BillplzPreauthCaptureInput = z.input<typeof BillplzPreauthCaptureInputSchema>;

/** The answer to a card charge, pre-authorisation or capture. */
export const BillplzCardChargeSchema = z.object({
	status: z.string(),
	amount: z.number().int().optional(),
	reference_id: OptionalText,
	preauth_id: OptionalText,
	message: OptionalText,
});
export type BillplzCardCharge = z.output<typeof BillplzCardChargeSchema>;
