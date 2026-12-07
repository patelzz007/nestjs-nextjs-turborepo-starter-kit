import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { EmailTransportError, MAILPIT_EMAIL_LOG_ID_HEADER, MailpitEmailTransport, MailpitSendRequestSchema, type MailpitFetch, type OutboundEmail } from "../index";

const BASE_URL = "http://localhost:8025";

const EMAIL: OutboundEmail = {
	emailLogId: "log-1",
	templateKey: "login-verification",
	from: "noreply@example.com",
	to: "jamie@example.com",
	subject: "Your code",
	html: "<p>123456</p>",
	text: "123456",
	cc: ["cc@example.com"],
	bcc: ["bcc@example.com"],
	replyTo: "support@example.com",
	headers: { "List-Unsubscribe": "<https://a/u>" },
	attachments: [{ filename: "a.pdf", contentType: "application/pdf", contentBase64: "QQ==" }],
};

/** A fetch answering one scripted response (or failure), recording the calls. */
function scriptedFetch(answer: Response | Error): { readonly fetch: MailpitFetch; readonly calls: { readonly url: string; readonly init: RequestInit }[] } {
	const calls: { readonly url: string; readonly init: RequestInit }[] = [];
	return {
		calls,
		fetch: (url: string, init: RequestInit): Promise<Response> => {
			calls.push({ url, init });
			return answer instanceof Response ? Promise.resolve(answer) : Promise.reject(answer);
		},
	};
}

/** A transport over a scripted fetch. */
function transport(
	answer: Response | Error,
	startHint?: string,
): { readonly mailpit: MailpitEmailTransport; readonly calls: { readonly url: string; readonly init: RequestInit }[] } {
	const script = scriptedFetch(answer);
	return {
		mailpit: new MailpitEmailTransport({ baseUrl: `${BASE_URL}//`, timeoutMs: 1_000, fetch: script.fetch, ...(startHint === undefined ? {} : { startHint }) }),
		calls: script.calls,
	};
}

describe("MailpitEmailTransport", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("posts Mailpit's send body, tagged with the template and the log id, and answers Mailpit's id", async () => {
		const { mailpit, calls } = transport(Response.json({ ID: "m_1" }));
		await expect(mailpit.deliver(EMAIL)).resolves.toStrictEqual({ providerMessageId: "m_1" });
		const [call] = calls;
		expect(call?.url).toBe(`${BASE_URL}/api/v1/send`);
		expect(MailpitSendRequestSchema.parse(z.json().parse(JSON.parse(z.string().parse(call?.init.body))))).toStrictEqual({
			From: { Email: "noreply@example.com" },
			To: [{ Email: "jamie@example.com" }],
			Cc: [{ Email: "cc@example.com" }],
			Bcc: ["bcc@example.com"],
			ReplyTo: [{ Email: "support@example.com" }],
			Subject: "Your code",
			Text: "123456",
			HTML: "<p>123456</p>",
			Tags: ["login-verification"],
			Headers: { "List-Unsubscribe": "<https://a/u>", [MAILPIT_EMAIL_LOG_ID_HEADER]: "log-1" },
			Attachments: [{ Filename: "a.pdf", ContentType: "application/pdf", Content: "QQ==" }],
		});
		expect(mailpit.provider).toBe("mailpit");
		expect(mailpit.baseUrl).toBe(BASE_URL);
	});

	it("sends no Reply-To when the email has none, through the global fetch by default", async () => {
		const script = scriptedFetch(Response.json({ ID: "m_2" }));
		vi.stubGlobal("fetch", script.fetch);
		await new MailpitEmailTransport({ baseUrl: BASE_URL, timeoutMs: 1_000 }).deliver({ ...EMAIL, replyTo: undefined });
		const [call] = script.calls;
		expect(MailpitSendRequestSchema.parse(z.json().parse(JSON.parse(z.string().parse(call?.init.body)))).ReplyTo).toStrictEqual([]);
	});

	it.each([
		{
			label: "a lost connection, with the start hint",
			answer: new TypeError("fetch failed"),
			hint: "start it with `pnpm mailpit`",
			kind: "transient",
			message: `Mailpit is not reachable at ${BASE_URL} (fetch failed) — start it with \`pnpm mailpit\``,
		},
		{
			label: "a rejection without a message, without a hint",
			answer: new Error(""),
			hint: undefined,
			kind: "transient",
			message: `Mailpit is not reachable at ${BASE_URL} (no answer)`,
		},
		{
			label: "a 4xx with Mailpit's error",
			answer: Response.json({ Error: "from not set" }, { status: 400 }),
			hint: undefined,
			kind: "rejected",
			message: "Mailpit refused the email: from not set",
		},
		{
			label: "a 5xx that is not JSON",
			answer: new Response("upstream down", { status: 503 }),
			hint: undefined,
			kind: "transient",
			message: "Mailpit refused the email: HTTP 503",
		},
		{ label: "an answer without an id", answer: Response.json({ unexpected: true }), hint: undefined, kind: "transient", message: "Mailpit returned no message id" },
	])("reports $label as $kind", async ({ answer, hint, kind, message }) => {
		const delivery = transport(answer, hint).mailpit.deliver(EMAIL);
		await expect(delivery).rejects.toBeInstanceOf(EmailTransportError);
		await expect(delivery).rejects.toMatchObject({ kind, message });
	});

	it("probes readiness and never rejects", async () => {
		const ready = transport(new Response("", { status: 200 }));
		await expect(ready.mailpit.isReachable()).resolves.toBe(true);
		expect(ready.calls.map((call) => call.url)).toStrictEqual([`${BASE_URL}/readyz`]);
		await expect(transport(new Response("", { status: 503 })).mailpit.isReachable(50)).resolves.toBe(false);
		await expect(transport(new TypeError("fetch failed")).mailpit.isReachable()).resolves.toBe(false);
	});
});
