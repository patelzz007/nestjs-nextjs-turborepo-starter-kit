import { createHmac } from "node:crypto";

import { EmailTransportError, type OutboundEmail } from "@kit/email";
import { VendorRateLimitedError, VendorRejectedError, VendorServerError, VendorTimeoutError, type VendorCallError } from "@kit/effect";
import { jsonAnswer, scriptedHttpClient } from "@kit/effect/testing";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
	RESEND_EMAIL_LOG_ID_TAG,
	ResendClient,
	resendDeliveryDetailOf,
	resendDeliveryStatusOf,
	ResendEmailTransport,
	resendFailureKindOf,
	resendFailureMessageOf,
	resendSendInputOf,
	resendTagOf,
	ResendWebhookEventSchema,
	resendWebhookVerifier,
	type ResendWebhookEvent,
} from "../index";

const OPTIONS = { apiKey: "re_key", retry: { attempts: 0, baseDelayMs: 1 } };
const CONTEXT = { vendor: "resend", operation: "sendEmail" };
const PLAIN: OutboundEmail = {
	emailLogId: "log-1",
	templateKey: "welcome",
	from: "a@acme.test",
	to: "b@example.com",
	subject: "Hi",
	html: "<p>Hi</p>",
	text: "Hi",
	cc: [],
	bcc: [],
	replyTo: undefined,
	headers: {},
	attachments: [],
};
const FULL: OutboundEmail = {
	...PLAIN,
	cc: ["c@example.com"],
	bcc: ["d@example.com"],
	replyTo: "help@acme.test",
	headers: { "List-Unsubscribe": "<https://a/u>" },
	attachments: [{ filename: "a.pdf", contentType: "application/pdf", contentBase64: "QQ==" }],
};

/** A refusal whose body is the given text. */
const refused = (status: number, reason: string): VendorCallError => new VendorRejectedError({ ...CONTEXT, status, reason });

describe("resendSendInputOf", () => {
	it("sends only the parts an email has, tagged with its log id", () => {
		expect(resendSendInputOf(PLAIN, "tag")).toStrictEqual({
			from: "a@acme.test",
			to: "b@example.com",
			subject: "Hi",
			html: "<p>Hi</p>",
			text: "Hi",
			tags: [{ name: "tag", value: "log-1" }],
		});
		expect(resendSendInputOf(FULL, RESEND_EMAIL_LOG_ID_TAG)).toMatchObject({
			cc: ["c@example.com"],
			bcc: ["d@example.com"],
			reply_to: "help@acme.test",
			headers: { "List-Unsubscribe": "<https://a/u>" },
			attachments: [{ filename: "a.pdf", content_type: "application/pdf", content: "QQ==" }],
		});
	});
});

describe("resendFailureKindOf", () => {
	it.each([
		{ label: "a named, final refusal", error: refused(422, '{"statusCode":422,"message":"bad","name":"validation_error"}'), kind: "rejected" },
		{ label: "a named, passing refusal", error: refused(409, '{"name":"concurrent_idempotent_requests"}'), kind: "transient" },
		{ label: "an unnamed conflict", error: refused(409, "conflict"), kind: "transient" },
		{ label: "an unnamed refusal (its name cut off)", error: refused(422, '{"statusCode":422,"message":"a very long'), kind: "rejected" },
		{ label: "a rate limit", error: new VendorRateLimitedError({ ...CONTEXT, retryAfterMs: null }), kind: "rate-limited" },
		{ label: "a server error", error: new VendorServerError({ ...CONTEXT, status: 500 }), kind: "transient" },
		{ label: "a timeout", error: new VendorTimeoutError({ ...CONTEXT, timeoutMs: 1 }), kind: "transient" },
	])("treats $label as $kind", ({ error, kind }) => {
		expect(resendFailureKindOf(error)).toBe(kind);
	});
});

describe("ResendEmailTransport", () => {
	it("sends with the log id as idempotency key and tag, and answers Resend's id", async () => {
		const script = scriptedHttpClient([jsonAnswer({ id: "em_1" })]);
		const transport = new ResendEmailTransport(new ResendClient(OPTIONS, script.layer));
		await expect(transport.deliver(PLAIN)).resolves.toStrictEqual({ providerMessageId: "em_1" });
		const [sent] = script.requests;
		expect(sent?.headers["idempotency-key"]).toBe("email-log/log-1");
		expect(z.object({ tags: z.array(z.object({ name: z.string(), value: z.string() })) }).parse(JSON.parse(sent?.body ?? "{}")).tags).toStrictEqual([
			{ name: "email_log_id", value: "log-1" },
		]);
		expect(transport.provider).toBe("resend");
	});

	it("takes its own tag and idempotency key", async () => {
		const script = scriptedHttpClient([jsonAnswer({ id: "em_2" })]);
		const transport = new ResendEmailTransport(new ResendClient(OPTIONS, script.layer), { logIdTag: "log", idempotencyKeyOf: (email): string => `k/${email.emailLogId}` });
		await transport.deliver(PLAIN);
		const [sent] = script.requests;
		expect(sent?.headers["idempotency-key"]).toBe("k/log-1");
		expect(sent?.body).toContain('"name":"log"');
	});

	it("rejects with an EmailTransportError of the failure's kind", async () => {
		const transport = new ResendEmailTransport(new ResendClient(OPTIONS, scriptedHttpClient([jsonAnswer({ name: "invalid_api_key", message: "bad key" }, 403)]).layer));
		const failure = transport.deliver(PLAIN);
		await expect(failure).rejects.toBeInstanceOf(EmailTransportError);
		await expect(failure).rejects.toMatchObject({ kind: "rejected", message: "Resend refused the email: bad key" });
	});

	it("words a failure with Resend's own message when the body holds one", () => {
		expect(resendFailureMessageOf(refused(422, '{"message":"The \\"to\\" field is invalid","name":"validation_error"}'))).toBe(
			'Resend refused the email: The \\"to\\" field is invalid',
		);
		expect(resendFailureMessageOf(refused(422, "<html>"))).toBe("Resend refused the email (HTTP 422)");
		expect(resendFailureMessageOf(new VendorTimeoutError({ ...CONTEXT, timeoutMs: 1 }))).toBe("Resend call failed (VendorTimeoutError)");
	});
});

describe("the webhook helpers", () => {
	const event = (type: string, data: object = {}): ResendWebhookEvent =>
		ResendWebhookEventSchema.parse({ type, created_at: "2026-12-04T10:00:00Z", data: { email_id: "em_1", ...data } });

	it("map each delivery event to its status, and the rest to none", () => {
		expect(["email.sent", "email.delivered", "email.bounced", "email.complained", "email.failed", "email.opened"].map(resendDeliveryStatusOf)).toStrictEqual([
			"sent",
			"delivered",
			"bounced",
			"complained",
			"failed",
			null,
		]);
	});

	it("read a bounce or complaint reason, capped, and nothing for other events", () => {
		expect(resendDeliveryDetailOf(event("email.bounced", { bounce: { bounce_type: "Permanent", message: "550 user unknown" } }), 300)).toBe("Permanent — 550 user unknown");
		expect(resendDeliveryDetailOf(event("email.complained", { complaint: { complaint_type: "abuse" } }), 3)).toBe("abu");
		expect(resendDeliveryDetailOf(event("email.complained", { complaint: { type: "x", reason: "y" } }), 300)).toBe("x — y");
		expect(resendDeliveryDetailOf(event("email.bounced", { bounce: {} }), 300)).toBeNull();
		expect(resendDeliveryDetailOf(event("email.delivered"), 300)).toBeNull();
	});

	it("read a tag the event carries", () => {
		expect(resendTagOf(event("email.sent", { tags: { email_log_id: "log-1" } }), RESEND_EMAIL_LOG_ID_TAG)).toBe("log-1");
		expect(resendTagOf(event("email.sent"), RESEND_EMAIL_LOG_ID_TAG)).toBeNull();
	});

	it("verify a Standard Webhooks signature with the endpoint's secret", () => {
		const key = Buffer.from("resend-test-key");
		const body = '{"type":"email.sent"}';
		const signature = createHmac("sha256", key).update(`msg_1.1764842400.${body}`).digest("base64");
		const verifier = resendWebhookVerifier(`whsec_${key.toString("base64")}`, () => 1_764_842_400_000);
		const headers = { "svix-id": "msg_1", "svix-timestamp": "1764842400", "svix-signature": `v1,${signature}` };
		expect(verifier.verify({ rawBody: Buffer.from(body), headers })).toStrictEqual({ verdict: "VALID" });
		expect(verifier.verify({ rawBody: Buffer.from(`${body} `), headers }).verdict).not.toBe("VALID");
	});
});
