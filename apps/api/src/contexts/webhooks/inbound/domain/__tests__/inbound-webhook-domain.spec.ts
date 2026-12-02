import { createHmac, generateKeyPairSync, sign } from "node:crypto";

import { RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH, RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { BILLPLZ_CALLBACK_PROFILE } from "../deliveries/provider-profiles";
import { deliveryIdOf, eventTypeOf } from "../deliveries/inbound-webhook-profile";
import { inboundWebhookRequest } from "../inbound-webhook-request";
import { keptHeaders } from "../kept-headers";
import { BILLPLZ_SIGNATURE_FIELD, BillplzSignatureVerifier } from "../signatures/billplz-x-signature.signature";
import { RsaSha256HeaderVerifier } from "../signatures/rsa-sha256-header.signature";
import { STANDARD_WEBHOOKS_TOLERANCE_SECONDS, StandardWebhooksVerifier } from "../signatures/standard-webhooks.signature";
import { twilioSignature } from "../signatures/twilio-request.signature";

const NOW_SECONDS = 1_800_000_000;
const MS_PER_SECOND = 1_000;
const SECRET_BYTES = Buffer.from("a shared secret for the test");

function standardRequest(timestamp: string): ReturnType<typeof inboundWebhookRequest> {
	return inboundWebhookRequest(Buffer.from("{}"), { "webhook-id": "msg_1", "webhook-timestamp": timestamp, "webhook-signature": "v1,AAAA" });
}

describe("inboundWebhookRequest", () => {
	it("joins a repeated header's values, lower-cases names, keeps single values, and reads a missing body as empty", () => {
		const request = inboundWebhookRequest(undefined, { "X-Forwarded-For": ["10.0.0.1", "10.0.0.2"], "Content-Type": "application/json", "X-Absent": undefined });

		expect(request.headers).toStrictEqual({ "x-forwarded-for": "10.0.0.1, 10.0.0.2", "content-type": "application/json", "x-absent": undefined });
		expect(request.rawBody.length).toBe(0);
	});
});

describe("keptHeaders", () => {
	it("cuts a value over its budget, ending it with a mark", () => {
		const kept = keptHeaders({ "user-agent": "x".repeat(RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH + 1) });

		expect(kept["user-agent"]).toHaveLength(RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH);
		expect(kept["user-agent"]?.endsWith("…")).toBe(true);
	});
});

describe("delivery identity", () => {
	it("has no delivery id when the joined id would be too long to store, and no event name when it is blank", () => {
		expect(deliveryIdOf(["x".repeat(RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH + 1)])).toBeNull();
		expect(eventTypeOf("   ")).toBeNull();
		expect(eventTypeOf(undefined)).toBeNull();
	});

	it("derives a Billplz delivery from the bill, its state and whether it is paid, the payment time optional", () => {
		const request = inboundWebhookRequest(Buffer.from("id=bill_1&state=paid&paid=true&paid_at=2026-12-01"), {});

		expect(BILLPLZ_CALLBACK_PROFILE.envelopeOf(request)).toStrictEqual({ deliveryId: "bill_1:paid:true:2026-12-01", eventType: "paid" });
		expect(BILLPLZ_CALLBACK_PROFILE.envelopeOf(inboundWebhookRequest(Buffer.from("id=bill_1&state=due&paid=false"), {}))).toStrictEqual({
			deliveryId: "bill_1:due:false:",
			eventType: "due",
		});
	});
});

describe("StandardWebhooksVerifier", () => {
	const verifier = new StandardWebhooksVerifier(SECRET_BYTES.toString("base64"), (): number => NOW_SECONDS * MS_PER_SECOND);

	it("takes a secret without the whsec_ prefix as the bare key", () => {
		const timestamp = String(NOW_SECONDS);
		const signature = createHmac("sha256", SECRET_BYTES).update(`msg_1.${timestamp}.`).update("{}").digest("base64");
		const request = inboundWebhookRequest(Buffer.from("{}"), { "webhook-id": "msg_1", "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` });

		expect(verifier.verify(request)).toStrictEqual({ verdict: "VALID" });
	});

	it("refuses a timestamp that is not whole seconds, and one too far in the future", () => {
		expect(verifier.verify(standardRequest("17e8"))).toStrictEqual({ verdict: "INVALID", reason: "Invalid Signature Headers" });
		expect(verifier.verify(standardRequest(String(NOW_SECONDS + STANDARD_WEBHOOKS_TOLERANCE_SECONDS + 1)))).toStrictEqual({
			verdict: "INVALID",
			reason: "Message timestamp too new",
		});
	});
});

describe("BillplzSignatureVerifier", () => {
	it("refuses a signature that is not a hex HMAC-SHA256", () => {
		const request = inboundWebhookRequest(Buffer.from(`id=bill_1&${BILLPLZ_SIGNATURE_FIELD}=not-hex`), {});

		expect(new BillplzSignatureVerifier("key").verify(request)).toStrictEqual({ verdict: "INVALID", reason: `${BILLPLZ_SIGNATURE_FIELD} is not a hex HMAC-SHA256` });
	});
});

describe("RsaSha256HeaderVerifier", () => {
	it("refuses, rather than crashing, when its public key is malformed", () => {
		const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
		const body = Buffer.from("{}");
		const request = inboundWebhookRequest(body, { "x-signature": sign("sha256", body, privateKey).toString("base64") });

		expect(new RsaSha256HeaderVerifier("x-signature", "not a pem").verify(request)).toStrictEqual({ verdict: "INVALID", reason: "signature or public key is malformed" });
	});
});

describe("twilioSignature", () => {
	it("signs the url followed by every parameter in key order", () => {
		const expected = createHmac("sha1", "token").update("https://x.test/smsAa1Bb2").digest("base64");

		expect(twilioSignature("token", "https://x.test/sms", { Bb: "2", Aa: "1" })).toBe(expected);
	});
});
