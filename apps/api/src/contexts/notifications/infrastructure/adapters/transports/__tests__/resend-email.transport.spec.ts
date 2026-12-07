import { jsonAnswer, scriptedHttpClient, type ScriptedAnswer } from "@kit/effect/testing";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { EMAIL_LOG_ID_TAG } from "../../../../domain/value-objects/email-log-id-tag.value-object";
import { EmailTransportError, type OutboundEmail } from "../email-transport";
import { ResendEmailTransport } from "../resend-email.transport";

const RESEND_ID = "re_1";
const SETTINGS = { apiKey: "re_test_only", timeoutMs: 5_000 };

const EMAIL: OutboundEmail = {
	emailLogId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
	templateKey: "verification",
	from: "noreply@example.com",
	to: "jamie@example.com",
	subject: "Verify your email",
	html: "<p>Verify</p>",
	text: "Verify",
	cc: [],
	bcc: [],
	replyTo: undefined,
	headers: {},
	attachments: [],
};

/** A transport answering from a script; `requests` records what it sent. */
function scripted(answers: readonly ScriptedAnswer[]): { readonly transport: ResendEmailTransport; readonly sentBody: () => z.output<ReturnType<typeof z.json>> } {
	const script = scriptedHttpClient(answers);
	const transport = new ResendEmailTransport(SETTINGS, script.layer);
	return {
		transport,
		sentBody: (): z.output<ReturnType<typeof z.json>> => {
			const [sent] = script.requests;
			return z.json().parse(JSON.parse(sent?.body ?? "null"));
		},
	};
}

/** Resend's refusal body for an error name. */
const refusal = (name: string, status: number): ScriptedAnswer => jsonAnswer({ statusCode: status, message: `Resend said ${name}`, name }, status);

describe("ResendEmailTransport", () => {
	it("sends with the email log id as tag AND idempotency key, and returns the Resend id twice", async () => {
		const script = scriptedHttpClient([jsonAnswer({ id: RESEND_ID })]);
		const transport = new ResendEmailTransport(SETTINGS, script.layer);

		await expect(transport.deliver(EMAIL)).resolves.toStrictEqual({ providerMessageId: RESEND_ID, resendId: RESEND_ID });

		const [sent] = script.requests;
		expect({ method: sent?.method, url: sent?.url, key: sent?.headers["idempotency-key"], auth: sent?.headers.authorization }).toStrictEqual({
			method: "POST",
			url: "https://api.resend.com/emails",
			key: `email-log/${EMAIL.emailLogId}`,
			auth: "Bearer re_test_only",
		});
		expect(z.json().parse(JSON.parse(sent?.body ?? "null"))).toStrictEqual({
			from: EMAIL.from,
			to: EMAIL.to,
			subject: EMAIL.subject,
			html: EMAIL.html,
			text: EMAIL.text,
			tags: [{ name: EMAIL_LOG_ID_TAG, value: EMAIL.emailLogId }],
		});
		await transport.onModuleDestroy();
	});

	it("sends files, extra headers, cc, bcc and reply-to when the email has them", async () => {
		const { transport, sentBody } = scripted([jsonAnswer({ id: RESEND_ID })]);

		await transport.deliver({
			...EMAIL,
			cc: ["cc@example.com"],
			bcc: ["bcc@example.com"],
			replyTo: "support@example.com",
			headers: { "List-Unsubscribe": "<https://example.com/u>" },
			attachments: [{ filename: "statement.pdf", contentType: "application/pdf", contentBase64: "JVBERg==" }],
		});

		expect(sentBody()).toMatchObject({
			cc: ["cc@example.com"],
			bcc: ["bcc@example.com"],
			reply_to: "support@example.com",
			headers: { "List-Unsubscribe": "<https://example.com/u>" },
			attachments: [{ filename: "statement.pdf", content_type: "application/pdf", content: "JVBERg==" }],
		});
	});

	it("rejects without an API key, before any network call, and has nothing to release", async () => {
		const transport = new ResendEmailTransport({ apiKey: null, timeoutMs: 5_000 });

		await expect(transport.deliver(EMAIL)).rejects.toMatchObject({ kind: "rejected" });
		await expect(transport.onModuleDestroy()).resolves.toBeUndefined();
	});

	it.each([
		["validation_error", 422, "rejected"],
		["invalid_api_key", 403, "rejected"],
		["daily_quota_exceeded", 403, "rejected"],
		["concurrent_idempotent_requests", 409, "transient"],
	])("maps the Resend error %s (HTTP %i) to a %s failure, keeping Resend's message", async (name: string, status: number, kind: string) => {
		const { transport } = scripted([refusal(name, status)]);

		await expect(transport.deliver(EMAIL)).rejects.toMatchObject({ kind, message: `Resend refused the email: Resend said ${name}` });
	});

	it("treats a rate limit as rate-limited, and a 5xx or a lost connection as transient, without retrying inside the call", async () => {
		const limited = scripted([jsonAnswer({ name: "rate_limit_exceeded" }, 429)]);
		await expect(limited.transport.deliver(EMAIL)).rejects.toMatchObject({ kind: "rate-limited" });

		const broken = scripted([jsonAnswer({ name: "internal_server_error" }, 500)]);
		await expect(broken.transport.deliver(EMAIL)).rejects.toMatchObject({ kind: "transient" });

		const unreachable = scripted([{ kind: "transport-failure", description: "socket hang up" }]);
		const delivery = unreachable.transport.deliver(EMAIL);
		await expect(delivery).rejects.toBeInstanceOf(EmailTransportError);
		await expect(delivery).rejects.toMatchObject({ kind: "transient", message: "Resend call failed (VendorTransportError)" });
	});

	it("treats a reply without an id as transient", async () => {
		const { transport } = scripted([jsonAnswer({ object: "email" })]);

		await expect(transport.deliver(EMAIL)).rejects.toMatchObject({ kind: "transient", message: "Resend call failed (VendorResponseInvalidError)" });
	});
});
