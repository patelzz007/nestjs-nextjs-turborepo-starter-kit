import { createHmac, generateKeyPairSync, sign } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
	constantTimeEquals,
	formFields,
	HmacSha256HeaderVerifier,
	hmacSha256HeaderSignature,
	inboundWebhookRequest,
	invalidSignature,
	missingSignature,
	missingStandardWebhookHeaders,
	presentHeader,
	RsaHeaderVerifier,
	RsaSha256HeaderVerifier,
	STANDARD_WEBHOOKS_TOLERANCE_SECONDS,
	StandardWebhooksVerifier,
	standardWebhookHeaders,
	TWILIO_SIGNATURE_HEADER,
	TwilioSignatureVerifier,
	twilioSignature,
	VALID_SIGNATURE,
} from "../index";

const NOW_SECONDS = 1_800_000_000;
const MS_PER_SECOND = 1_000;
const SECRET_BYTES = Buffer.from("a shared secret for the test");
const BODY = Buffer.from('{"event":"paid"}');

describe("inboundWebhookRequest and presentHeader", () => {
	it("joins a repeated header's values, lower-cases names, keeps single values, and reads a missing body as empty", () => {
		const request = inboundWebhookRequest(undefined, { "X-Forwarded-For": ["10.0.0.1", "10.0.0.2"], "Content-Type": "application/json", "X-Absent": undefined });

		expect(request.headers).toStrictEqual({ "x-forwarded-for": "10.0.0.1, 10.0.0.2", "content-type": "application/json", "x-absent": undefined });
		expect(request.rawBody.length).toBe(0);
		expect(inboundWebhookRequest(BODY, {}).rawBody).toBe(BODY);
	});

	it("reads a header as absent when it is missing or empty", () => {
		expect(presentHeader({ a: "1", b: "", c: undefined }, "a")).toBe("1");
		expect(presentHeader({ a: "1", b: "", c: undefined }, "b")).toBeUndefined();
		expect(presentHeader({ a: "1", b: "", c: undefined }, "c")).toBeUndefined();
	});
});

describe("formFields and the verdicts", () => {
	it("parses a form body in order, a repeated field keeping its last value", () => {
		expect([...formFields(Buffer.from("b=2&a=1&b=3"))]).toStrictEqual([
			["b", "3"],
			["a", "1"],
		]);
	});

	it("builds the three verdicts and compares bytes of any length", () => {
		expect(VALID_SIGNATURE).toStrictEqual({ verdict: "VALID" });
		expect(missingSignature("why")).toStrictEqual({ verdict: "MISSING", reason: "why" });
		expect(invalidSignature("why")).toStrictEqual({ verdict: "INVALID", reason: "why" });
		expect(constantTimeEquals(Buffer.from("same"), Buffer.from("same"))).toBe(true);
		expect(constantTimeEquals(Buffer.from("short"), Buffer.from("a much longer value"))).toBe(false);
	});
});

describe("HmacSha256HeaderVerifier", () => {
	const github = { header: "x-hub-signature-256", prefix: "sha256=" };
	const verifier = new HmacSha256HeaderVerifier(github, "secret");

	it("accepts the provider's own signature, in either case of hex", () => {
		const signature = hmacSha256HeaderSignature(github, "secret", BODY);
		expect(verifier.verify(inboundWebhookRequest(BODY, { [github.header]: signature }))).toStrictEqual(VALID_SIGNATURE);
		expect(verifier.verify(inboundWebhookRequest(BODY, { [github.header]: `sha256=${signature.slice("sha256=".length).toUpperCase()}` }))).toStrictEqual(VALID_SIGNATURE);
	});

	it("refuses a missing header, a wrong prefix, a digest that is not hex SHA-256, and other bytes", () => {
		const signature = hmacSha256HeaderSignature(github, "secret", BODY);
		expect(verifier.verify(inboundWebhookRequest(BODY, {}))).toStrictEqual(missingSignature("no x-hub-signature-256 header"));
		expect(verifier.verify(inboundWebhookRequest(BODY, { [github.header]: "sha1=abc" }))).toStrictEqual(invalidSignature('x-hub-signature-256 does not start with "sha256="'));
		expect(verifier.verify(inboundWebhookRequest(BODY, { [github.header]: "sha256=abc" }))).toStrictEqual(invalidSignature("x-hub-signature-256 is not a hex HMAC-SHA256"));
		expect(verifier.verify(inboundWebhookRequest(BODY, { [github.header]: `sha256=${"z".repeat(64)}` }))).toStrictEqual(
			invalidSignature("x-hub-signature-256 is not a hex HMAC-SHA256"),
		);
		expect(verifier.verify(inboundWebhookRequest(Buffer.from("other"), { [github.header]: signature }))).toStrictEqual(invalidSignature("signature does not match the body"));
	});
});

describe("StandardWebhooksVerifier", () => {
	const now = (): number => NOW_SECONDS * MS_PER_SECOND;
	const prefixed = new StandardWebhooksVerifier(`whsec_${SECRET_BYTES.toString("base64")}`, now);
	const bare = new StandardWebhooksVerifier(SECRET_BYTES.toString("base64"), now);

	function signed(timestamp: string, headerPrefix = "webhook"): ReturnType<typeof inboundWebhookRequest> {
		const signature = createHmac("sha256", SECRET_BYTES).update(`msg_1.${timestamp}.`).update(BODY).digest("base64");
		return inboundWebhookRequest(BODY, {
			[`${headerPrefix}-id`]: "msg_1",
			[`${headerPrefix}-timestamp`]: timestamp,
			[`${headerPrefix}-signature`]: `v0,AAAA v1,${signature}`,
		});
	}

	it("accepts a signature among several, under the webhook-* or the svix-* names, with or without the whsec_ prefix", () => {
		expect(prefixed.verify(signed(String(NOW_SECONDS)))).toStrictEqual(VALID_SIGNATURE);
		expect(bare.verify(signed(String(NOW_SECONDS), "svix"))).toStrictEqual(VALID_SIGNATURE);
	});

	it("names every missing header", () => {
		expect(missingStandardWebhookHeaders({ "webhook-id": "x" })).toStrictEqual(["webhook-timestamp/svix-timestamp", "webhook-signature/svix-signature"]);
		expect(standardWebhookHeaders({ "svix-id": "x" })).toStrictEqual({ id: "x", timestamp: undefined, signature: undefined });
		expect(prefixed.verify(inboundWebhookRequest(BODY, { "webhook-id": "x" }))).toStrictEqual(
			missingSignature("Missing required headers: webhook-timestamp/svix-timestamp, webhook-signature/svix-signature"),
		);
	});

	it("refuses a timestamp that is not whole seconds, too old or too new, and a signature that matches nothing", () => {
		expect(prefixed.verify(signed("17e8"))).toStrictEqual(invalidSignature("Invalid Signature Headers"));
		expect(prefixed.verify(signed(String(NOW_SECONDS - STANDARD_WEBHOOKS_TOLERANCE_SECONDS - 1)))).toStrictEqual(invalidSignature("Message timestamp too old"));
		expect(prefixed.verify(signed(String(NOW_SECONDS + STANDARD_WEBHOOKS_TOLERANCE_SECONDS + 1)))).toStrictEqual(invalidSignature("Message timestamp too new"));
		const request = inboundWebhookRequest(BODY, { "webhook-id": "msg_1", "webhook-timestamp": String(NOW_SECONDS), "webhook-signature": "v1 v1,AAAA" });
		expect(prefixed.verify(request)).toStrictEqual(invalidSignature("No matching signature found"));
	});
});

describe("RsaSha256HeaderVerifier", () => {
	const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
	const verifier = new RsaSha256HeaderVerifier("x-signature", publicKeyPem);

	it("accepts the provider's signature and refuses a missing header or other bytes", () => {
		const signature = sign("sha256", BODY, privateKey).toString("base64");
		expect(verifier.verify(inboundWebhookRequest(BODY, { "x-signature": signature }))).toStrictEqual(VALID_SIGNATURE);
		expect(verifier.verify(inboundWebhookRequest(BODY, {}))).toStrictEqual(missingSignature("no x-signature header"));
		expect(verifier.verify(inboundWebhookRequest(Buffer.from("other"), { "x-signature": signature }))).toStrictEqual(invalidSignature("signature does not match the body"));
	});

	it("refuses, rather than crashing, when its public key is malformed", () => {
		const request = inboundWebhookRequest(BODY, { "x-signature": sign("sha256", BODY, privateKey).toString("base64") });
		expect(new RsaSha256HeaderVerifier("x-signature", "not a pem").verify(request)).toStrictEqual(invalidSignature("signature or public key is malformed"));
	});

	it("checks the digest it was given: a SHA-512 verifier accepts a SHA-512 signature and refuses a SHA-256 one", () => {
		const sha512 = new RsaHeaderVerifier("x-signature", publicKeyPem, "sha512");
		expect(sha512.verify(inboundWebhookRequest(BODY, { "x-signature": sign("sha512", BODY, privateKey).toString("base64") }))).toStrictEqual(VALID_SIGNATURE);
		expect(sha512.verify(inboundWebhookRequest(BODY, { "x-signature": sign("sha256", BODY, privateKey).toString("base64") }))).toStrictEqual(
			invalidSignature("signature does not match the body"),
		);
	});
});

describe("TwilioSignatureVerifier", () => {
	const url = "https://x.test/sms";

	it("signs the url followed by every parameter in key order", () => {
		const expected = createHmac("sha1", "token").update("https://x.test/smsAa1Bb2").digest("base64");
		expect(twilioSignature("token", url, { Bb: "2", Aa: "1" })).toBe(expected);
	});

	it("accepts Twilio's signature of the posted form, and refuses a missing or wrong one", () => {
		const verifier = new TwilioSignatureVerifier("token", url);
		const body = Buffer.from("Bb=2&Aa=1");
		const signature = twilioSignature("token", url, { Aa: "1", Bb: "2" });
		expect(verifier.verify(inboundWebhookRequest(body, { [TWILIO_SIGNATURE_HEADER]: signature }))).toStrictEqual(VALID_SIGNATURE);
		expect(verifier.verify(inboundWebhookRequest(body, {}))).toStrictEqual(missingSignature("no x-twilio-signature header"));
		expect(verifier.verify(inboundWebhookRequest(body, { [TWILIO_SIGNATURE_HEADER]: "wrong" }))).toStrictEqual(
			invalidSignature("signature does not match the URL and fields"),
		);
	});
});
