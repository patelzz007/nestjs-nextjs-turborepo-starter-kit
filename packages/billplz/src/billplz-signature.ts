import { createHmac } from "node:crypto";

import {
	constantTimeEquals,
	formFields,
	invalidSignature,
	missingSignature,
	VALID_SIGNATURE,
	type InboundWebhookRequest,
	type SignatureCheck,
	type WebhookSignatureVerifier,
} from "@kit/signature";

// Billplz's X Signature (https://billplz.github.io/api_slate/#x-signature), moved here from `@kit/signature`
// (decision of 2026-12-04: one provider's scheme belongs to its kit). HMAC-SHA256 (hex), keyed by the X Signature key,
// over every field but the signature as `key + value` — a nested key's brackets dropped (`billplz[id]` → `billplzid`) —
// sorted ascending (case-insensitive) and joined with `|`. It signs bill callbacks and payout callbacks (`x_signature`
// form field), redirects (`billplz[x_signature]` query parameter) and card callbacks (`checksum` form field). Billplz
// signs no timestamp; a replay is caught by the delivery id.

/** The form field that carries a callback's signature (it is not part of what is signed). */
export const BILLPLZ_SIGNATURE_FIELD = "x_signature";
/** The form field that carries a card callback's signature. */
export const BILLPLZ_CARD_CHECKSUM_FIELD = "checksum";
/** The query parameter that carries a redirect's signature. */
export const BILLPLZ_REDIRECT_SIGNATURE_PARAMETER = "billplz[x_signature]";

const HEX_SHA256_PATTERN = /^[0-9a-f]{64}$/u;
const SOURCE_SEPARATOR = "|";
const KEY_BRACKETS = /[[\]]/gu;
/** The fields a redirect's signature covers carry this prefix. */
const REDIRECT_PREFIX = "billplz[";

/**
 * The X Signature source string of a set of fields: every field but `signatureField`, as `key + value` with brackets
 * dropped from the key, sorted case-insensitively and joined with `|`.
 *
 * **How to use:** `billplzSignatureSource(new Map(Object.entries(fields)))`.
 * **Where to use:** signing (tests, the fake side of an integration) and verifying.
 * **Design:** SRP — the canonical form only, pure; shared by every Billplz signature (DRY).
 */
export function billplzSignatureSource(fields: ReadonlyMap<string, string>, signatureField: string = BILLPLZ_SIGNATURE_FIELD): string {
	return [...fields.entries()]
		.filter(([key]: [string, string]): boolean => key !== signatureField)
		.map(([key, value]: [string, string]): string => `${key.replace(KEY_BRACKETS, "")}${value}`)
		.sort((left: string, right: string): number => left.toLowerCase().localeCompare(right.toLowerCase(), "en"))
		.join(SOURCE_SEPARATOR);
}

/**
 * HMAC-SHA256 (hex) of the source string with the X Signature key.
 *
 * **How to use:** `billplzSignature(fields, xSignatureKey)`.
 * **Where to use:** verifying, and building signed test callbacks.
 * **Design:** SRP — one digest over {@link billplzSignatureSource}.
 */
export function billplzSignature(fields: ReadonlyMap<string, string>, key: string, signatureField: string = BILLPLZ_SIGNATURE_FIELD): string {
	return createHmac("sha256", key).update(billplzSignatureSource(fields, signatureField)).digest("hex");
}

/**
 * Checks a presented signature against the fields, in constant time.
 *
 * **Design:** SRP — one comparison shared by the callback verifier and the redirect check (DRY).
 */
function checkSignature(fields: ReadonlyMap<string, string>, key: string, signatureField: string): SignatureCheck {
	const presented = fields.get(signatureField);
	if (presented === undefined || presented.length === 0) {
		return missingSignature(`no ${signatureField} field`);
	}
	if (!HEX_SHA256_PATTERN.test(presented)) {
		return invalidSignature(`${signatureField} is not a hex HMAC-SHA256`);
	}
	const expected = Buffer.from(billplzSignature(fields, key, signatureField), "hex");
	return constantTimeEquals(Buffer.from(presented, "hex"), expected) ? VALID_SIGNATURE : invalidSignature("signature does not match the fields");
}

/**
 * Verifies a Billplz form callback (bill, payout or — with `BILLPLZ_CARD_CHECKSUM_FIELD` — card) by its X Signature.
 *
 * **How to use:** `new BillplzSignatureVerifier(xSignatureKey).verify(inboundWebhookRequest(rawBody, headers))`.
 * **Where to use:** the gateway adapter, and a product's inbound-webhook route for Billplz.
 * **Design:** Polymorphism — implements `@kit/signature`'s `WebhookSignatureVerifier` port (LSP); OCP — the signature
 * field is a parameter, so card callbacks need no new class.
 */
export class BillplzSignatureVerifier implements WebhookSignatureVerifier {
	/**
	 * Keys the verifier.
	 *
	 * **How to use:** `new BillplzSignatureVerifier(key)` or `new BillplzSignatureVerifier(key, BILLPLZ_CARD_CHECKSUM_FIELD)`.
	 * **Where to use:** once per configured account.
	 * **Design:** Encapsulation — the key stays private.
	 */
	public constructor(
		private readonly _xSignatureKey: string,
		private readonly _signatureField: string = BILLPLZ_SIGNATURE_FIELD,
	) {}

	/**
	 * VALID, MISSING or INVALID for one callback's form body.
	 *
	 * **How to use:** `verifier.verify(request).verdict === "VALID"`.
	 * **Where to use:** before reading any field of a callback.
	 * **Design:** SRP — parses the form and delegates the comparison.
	 */
	public verify(request: InboundWebhookRequest): SignatureCheck {
		return checkSignature(formFields(request.rawBody), this._xSignatureKey, this._signatureField);
	}
}

/** What a genuine X Signature redirect says about a bill. */
export interface BillplzRedirect {
	readonly billId: string;
	readonly paid: boolean;
	readonly paidAt: string | null;
	readonly transactionId: string | null;
	readonly transactionStatus: string | null;
}

/**
 * Reads a payer's redirect back from Billplz (`?billplz[id]=…&billplz[paid]=…&billplz[x_signature]=…`) after checking
 * its X Signature; null when the signature is missing or wrong, or the bill id is absent. Only the `billplz[…]`
 * parameters are signed, so anything else on the URL is ignored.
 *
 * **How to use:** `const redirect = readBillplzRedirect(new URL(request.url).searchParams, xSignatureKey);`.
 * **Where to use:** the product's return page, for an instant status (the callback stays the source of truth).
 * **Design:** SRP — verification then a typed read; never trusts a parameter before the signature checked out.
 */
export function readBillplzRedirect(query: URLSearchParams, xSignatureKey: string): BillplzRedirect | null {
	const fields = new Map([...query.entries()].filter(([key]: [string, string]): boolean => key.startsWith(REDIRECT_PREFIX)));
	const billId = fields.get("billplz[id]");
	if (checkSignature(fields, xSignatureKey, BILLPLZ_REDIRECT_SIGNATURE_PARAMETER).verdict !== "VALID" || billId === undefined) {
		return null;
	}
	return {
		billId,
		paid: fields.get("billplz[paid]") === "true",
		paidAt: fields.get("billplz[paid_at]") ?? null,
		transactionId: fields.get("billplz[transaction_id]") ?? null,
		transactionStatus: fields.get("billplz[transaction_status]") ?? null,
	};
}
