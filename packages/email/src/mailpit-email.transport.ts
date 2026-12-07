import { z } from "zod";

import { MailpitErrorResponseSchema, MailpitSendRequestSchema, MailpitSendResponseSchema, type MailpitAddress, type MailpitSendRequest } from "./contracts/index";
import { EmailTransport, EmailTransportError, type EmailDeliveryReceipt, type OutboundEmail } from "./email-transport";

/** Mailpit's HTTP send endpoint. */
const MAILPIT_SEND_PATH = "/api/v1/send";
/** Mailpit's readiness endpoint. */
const MAILPIT_READY_PATH = "/readyz";
/** The header carrying the product's email log id, so a message in the inbox can be traced back to its row. */
export const MAILPIT_EMAIL_LOG_ID_HEADER = "X-Email-Log-Id";
/** A readiness probe only asks "is it running?": a local process answers at once or not at all. */
const DEFAULT_PROBE_TIMEOUT_MS = 2_000;
const HTTP_SERVER_ERROR_MIN_STATUS = 500;
const JsonSchema = z.json();

/** A `fetch`-shaped function (the global one by default; tests pass a scripted one). */
export type MailpitFetch = (url: string, init: RequestInit) => Promise<Response>;

/** Where Mailpit runs and how long a send may take. */
export interface MailpitEmailTransportOptions {
	/** Mailpit's base URL (web inbox and HTTP API), e.g. `http://localhost:8025`; trailing slashes are ignored. */
	readonly baseUrl: string;
	/** One send's time limit. */
	readonly timeoutMs: number;
	/** How to start Mailpit in this product (e.g. "start it with `pnpm mailpit`"), added to an unreachable error. */
	readonly startHint?: string;
	readonly fetch?: MailpitFetch;
}

/**
 * A body read as JSON, or null when it is not JSON (some proxy errors): such a body carries no detail worth reading.
 *
 * **Design:** SRP — one tolerant parse.
 */
function jsonOrNull(text: string): z.output<typeof JsonSchema> | null {
	try {
		return JsonSchema.parse(JSON.parse(text));
	} catch {
		return null;
	}
}

/**
 * Delivers into a local Mailpit inbox: nothing leaves the machine, and the inbox's web page and HTTP API let a
 * developer (or an agent driving the product) read one-time codes and links. Mailpit has no idempotency keys, so a
 * retry after a timeout can store a second copy: harmless in a local inbox, and the reason it is never used where real
 * recipients exist.
 *
 * **How to use:** `new MailpitEmailTransport({ baseUrl: "http://localhost:8025", timeoutMs: 10_000 }).deliver(email)`;
 * `await transport.isReachable()` at start-up to warn early.
 * **Where to use:** local development and end-to-end tests, bound behind the `EmailTransport` port.
 * **Design:** Inheritance / LSP — a drop-in `EmailTransport`; DIP — `fetch` is injectable; SRP — maps the email to
 * Mailpit's body and Mailpit's answers to the port's errors.
 */
export class MailpitEmailTransport extends EmailTransport {
	public readonly provider: string = "mailpit";
	private readonly _baseUrl: string;
	private readonly _fetch: MailpitFetch;

	/**
	 * Keeps the options.
	 *
	 * **How to use:** `new MailpitEmailTransport({ baseUrl, timeoutMs })`.
	 * **Where to use:** where the product binds its development transport.
	 * **Design:** DIP — the HTTP function is injected (the global `fetch` by default).
	 */
	public constructor(private readonly _options: MailpitEmailTransportOptions) {
		super();
		this._baseUrl = _options.baseUrl.replace(/\/+$/u, "");
		this._fetch = _options.fetch ?? ((url: string, init: RequestInit): Promise<Response> => fetch(url, init));
	}

	/**
	 * Hands the email to Mailpit; resolves with Mailpit's message id. A lost connection or a 5xx is `transient`, any
	 * other refusal `rejected`.
	 *
	 * **How to use:** `await transport.deliver(email)`.
	 * **Where to use:** the product's delivery step.
	 * **Design:** SRP — one call and its translation.
	 */
	public async deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt> {
		const body: MailpitSendRequest = MailpitSendRequestSchema.parse({
			From: { Email: email.from },
			To: [{ Email: email.to }],
			Cc: email.cc.map((address: string): MailpitAddress => ({ Email: address })),
			Bcc: [...email.bcc],
			ReplyTo: email.replyTo === undefined ? [] : [{ Email: email.replyTo }],
			Subject: email.subject,
			Text: email.text,
			HTML: email.html,
			Tags: [email.templateKey],
			Headers: { ...email.headers, [MAILPIT_EMAIL_LOG_ID_HEADER]: email.emailLogId },
			Attachments: email.attachments.map((file) => ({ Filename: file.filename, ContentType: file.contentType, Content: file.contentBase64 })),
		});
		let response: Response;
		try {
			response = await this._fetch(`${this._baseUrl}${MAILPIT_SEND_PATH}`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(this._options.timeoutMs),
			});
		} catch (error: unknown) {
			// Only an Error's own message is kept: anything else rejected is never stringified.
			const detail = error instanceof Error && error.message.length > 0 ? error.message : "no answer";
			const hint = this._options.startHint === undefined ? "" : ` — ${this._options.startHint}`;
			throw new EmailTransportError(`Mailpit is not reachable at ${this._baseUrl} (${detail})${hint}`, "transient", { cause: error });
		}
		const payload = jsonOrNull(await response.text());
		if (!response.ok) {
			const refusal = MailpitErrorResponseSchema.safeParse(payload);
			const detail = refusal.success ? refusal.data.Error : `HTTP ${String(response.status)}`;
			throw new EmailTransportError(`Mailpit refused the email: ${detail}`, response.status >= HTTP_SERVER_ERROR_MIN_STATUS ? "transient" : "rejected");
		}
		const accepted = MailpitSendResponseSchema.safeParse(payload);
		if (!accepted.success) {
			throw new EmailTransportError("Mailpit returned no message id", "transient");
		}
		return { providerMessageId: accepted.data.ID };
	}

	/**
	 * Whether Mailpit answers its readiness probe.
	 *
	 * **How to use:** `if (!(await transport.isReachable())) warn("start Mailpit")`.
	 * **Where to use:** application start-up, so a missing inbox is reported before the first send fails.
	 * **Design:** SRP — one probe; total (never rejects).
	 */
	public async isReachable(probeTimeoutMs: number = DEFAULT_PROBE_TIMEOUT_MS): Promise<boolean> {
		try {
			const response = await this._fetch(`${this._baseUrl}${MAILPIT_READY_PATH}`, { signal: AbortSignal.timeout(probeTimeoutMs) });
			return response.ok;
		} catch {
			return false;
		}
	}

	/**
	 * The base URL sends go to (trailing slashes removed).
	 *
	 * **How to use:** in a start-up warning (`no Mailpit answers at ${transport.baseUrl}`).
	 * **Where to use:** messages to a developer.
	 * **Design:** Encapsulation — read-only access to the normalised URL.
	 */
	public get baseUrl(): string {
		return this._baseUrl;
	}
}
