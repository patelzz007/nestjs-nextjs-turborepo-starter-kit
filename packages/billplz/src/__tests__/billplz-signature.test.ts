import { inboundWebhookRequest, invalidSignature, missingSignature, VALID_SIGNATURE } from "@kit/signature";
import { describe, expect, it } from "vitest";

import { BILLPLZ_CARD_CHECKSUM_FIELD, BILLPLZ_SIGNATURE_FIELD, BillplzSignatureVerifier, billplzSignature, billplzSignatureSource, readBillplzRedirect } from "../index";

// The worked examples of Billplz's public API reference (https://billplz.github.io/api_slate/#x-signature), read
// 2026-12-04: known keys, fields and signatures, so these tests pin the scheme to Billplz's own numbers.
const DOCS_KEY = "S-s7b4yWpp9h7rrkNM1i3Z_g";
const DOCS_CALLBACK = {
	id: "zq0tm2wc",
	collection_id: "yhx5t1pp",
	paid: "true",
	state: "paid",
	amount: "100",
	paid_amount: "100",
	due_at: "2018-9-27",
	email: "tester@test.com",
	mobile: "",
	name: "TESTER",
	url: "http://www.billplz-sandbox.com/bills/zq0tm2wc",
	paid_at: "2018-09-27 15:15:09 +0800",
};
const DOCS_CALLBACK_SIGNATURE = "0fe0a20b8d557eeae570377783d062a3816a9ea80f368860bacfa7ec3ca4d00e";
const DOCS_REDIRECT_SIGNATURE = "4aab095fe5a39b1d534500988f9a0cb085cd1b6d5bbb55dd4e02ea6fa102b47b";

/** A form body with the given fields and signature field. */
function form(fields: Readonly<Record<string, string>>): Buffer {
	return Buffer.from(new URLSearchParams(fields).toString());
}

describe("the X Signature", () => {
	it("matches Billplz's documented source string and signature for a bill request", () => {
		const fields = new Map(
			Object.entries({
				collection_id: "inbmmepb",
				description: "testing",
				email: "api@billplz.com",
				name: "Michael",
				amount: "200",
				callback_url: "https://example.com/webhook",
			}),
		);
		expect(billplzSignatureSource(fields)).toBe("amount200|callback_urlhttps://example.com/webhook|collection_idinbmmepb|descriptiontesting|emailapi@billplz.com|nameMichael");
		expect(billplzSignature(fields, "abc123cde456")).toBe("ef5e54a22af0925cba88fab467119742e90262e3646eea1dee3949938daf3a38");
	});

	it("matches Billplz's documented callback signature, and verifies that callback", () => {
		expect(billplzSignature(new Map(Object.entries(DOCS_CALLBACK)), DOCS_KEY)).toBe(DOCS_CALLBACK_SIGNATURE);
		const request = inboundWebhookRequest(form({ ...DOCS_CALLBACK, [BILLPLZ_SIGNATURE_FIELD]: DOCS_CALLBACK_SIGNATURE }), {});
		expect(new BillplzSignatureVerifier(DOCS_KEY).verify(request)).toStrictEqual(VALID_SIGNATURE);
	});

	it("leaves the signature field out and keeps an empty value's key", () => {
		expect(
			billplzSignatureSource(
				new Map([
					["paid", "true"],
					["Amount", "100"],
					["id", "x"],
					["mobile", ""],
					["x_signature", "sig"],
				]),
			),
		).toBe("Amount100|idx|mobile|paidtrue");
	});

	it("refuses a missing, empty, non-hex or wrong signature", () => {
		const verifier = new BillplzSignatureVerifier("key");
		const fields = { id: "bill_1", paid: "true" };
		expect(verifier.verify(inboundWebhookRequest(form(fields), {}))).toStrictEqual(missingSignature("no x_signature field"));
		expect(verifier.verify(inboundWebhookRequest(form({ ...fields, x_signature: "" }), {}))).toStrictEqual(missingSignature("no x_signature field"));
		expect(verifier.verify(inboundWebhookRequest(form({ ...fields, x_signature: "not-hex" }), {}))).toStrictEqual(invalidSignature("x_signature is not a hex HMAC-SHA256"));
		const forged = billplzSignature(new Map(Object.entries(fields)), "other key");
		expect(verifier.verify(inboundWebhookRequest(form({ ...fields, x_signature: forged }), {}))).toStrictEqual(invalidSignature("signature does not match the fields"));
	});

	it("verifies a card callback by its checksum field", () => {
		const fields = { id: "card_1", card_number: "4242", token: "tok", status: "active" };
		const checksum = billplzSignature(new Map(Object.entries(fields)), "key", BILLPLZ_CARD_CHECKSUM_FIELD);
		const verifier = new BillplzSignatureVerifier("key", BILLPLZ_CARD_CHECKSUM_FIELD);
		expect(verifier.verify(inboundWebhookRequest(form({ ...fields, checksum }), {}))).toStrictEqual(VALID_SIGNATURE);
	});
});

describe("readBillplzRedirect", () => {
	const documented = (): URLSearchParams =>
		new URLSearchParams({
			"billplz[id]": "zq0tm2wc",
			"billplz[paid]": "true",
			"billplz[paid_at]": "2018-09-27 15:15:09 +0800",
			"billplz[x_signature]": DOCS_REDIRECT_SIGNATURE,
		});

	it("reads Billplz's documented redirect, ignoring parameters Billplz did not sign", () => {
		const query = documented();
		query.set("utm_source", "email");
		expect(readBillplzRedirect(query, DOCS_KEY)).toStrictEqual({
			billId: "zq0tm2wc",
			paid: true,
			paidAt: "2018-09-27 15:15:09 +0800",
			transactionId: null,
			transactionStatus: null,
		});
	});

	it("reads the extra completion information when signed, and refuses a tampered, unsigned or id-less redirect", () => {
		const fields = new Map([
			["billplz[id]", "b1"],
			["billplz[paid]", "false"],
			["billplz[transaction_id]", "t1"],
			["billplz[transaction_status]", "failed"],
		]);
		const signed = new URLSearchParams([...fields, ["billplz[x_signature]", billplzSignature(fields, "key", "billplz[x_signature]")]]);
		expect(readBillplzRedirect(signed, "key")).toStrictEqual({ billId: "b1", paid: false, paidAt: null, transactionId: "t1", transactionStatus: "failed" });

		const tampered = documented();
		tampered.set("billplz[paid]", "false");
		expect(readBillplzRedirect(tampered, DOCS_KEY)).toBeNull();
		expect(readBillplzRedirect(new URLSearchParams({ "billplz[id]": "zq0tm2wc" }), DOCS_KEY)).toBeNull();
		const noId = new Map([["billplz[paid]", "true"]]);
		expect(readBillplzRedirect(new URLSearchParams([...noId, ["billplz[x_signature]", billplzSignature(noId, "key", "billplz[x_signature]")]]), "key")).toBeNull();
	});
});
