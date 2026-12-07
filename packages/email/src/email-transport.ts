/** A file travelling inside an email: what a mail app lists under Attachments. */
export interface OutboundEmailAttachment {
	readonly filename: string;
	readonly contentType: string;
	readonly contentBase64: string;
}

/** One fully rendered email, ready to hand to a provider. */
export interface OutboundEmail {
	/** The product's id for this send: the idempotency key of the call, and the tag provider events come back with. */
	readonly emailLogId: string;
	/** Template key (e.g. `login-verification`): lets a local inbox be searched by template. */
	readonly templateKey: string;
	readonly from: string;
	readonly to: string;
	readonly subject: string;
	readonly html: string;
	readonly text: string;
	readonly cc: readonly string[];
	readonly bcc: readonly string[];
	readonly replyTo: string | undefined;
	/** Extra headers, e.g. RFC 8058 `List-Unsubscribe` / `List-Unsubscribe-Post`. */
	readonly headers: Readonly<Record<string, string>>;
	readonly attachments: readonly OutboundEmailAttachment[];
}

/** What a provider answers for an accepted email. */
export interface EmailDeliveryReceipt {
	/** The provider's own message id: logged, and the id its delivery events name. */
	readonly providerMessageId: string;
}

/**
 * How a rejected delivery should be handled:
 * - `transient`    — retrying can help (network failure, provider 5xx, a timeout);
 * - `rejected`     — the provider refused this email or the credentials; retrying cannot help;
 * - `rate-limited` — the provider's sending quota is exhausted; not retried now.
 */
export type EmailTransportFailureKind = "transient" | "rejected" | "rate-limited";

/**
 * A provider-specific failure in the kit's terms.
 *
 * **How to use:** `catch (error) { if (error instanceof EmailTransportError && error.kind === "transient") retryLater(); }`.
 * **Where to use:** thrown by every `EmailTransport`; a product maps it to its own delivery outcome.
 * **Design:** Inheritance — a plain `Error`; Encapsulation — the kind is fixed at construction.
 */
export class EmailTransportError extends Error {
	/**
	 * Builds the error from a message, a kind and an optional cause.
	 *
	 * **How to use:** `new EmailTransportError("quota exhausted", "rate-limited")`.
	 * **Where to use:** transports.
	 * **Design:** SRP — stores what it is given.
	 */
	public constructor(
		message: string,
		public readonly kind: EmailTransportFailureKind,
		options?: ErrorOptions,
	) {
		super(message, options);
		this.name = "EmailTransportError";
	}
}

/**
 * Delivers one rendered email through one provider. Implementations translate every provider failure into an
 * {@link EmailTransportError}; their own retries of transient failures happen inside `deliver`.
 *
 * **How to use:** `class MyTransport extends EmailTransport { readonly provider = "acme"; deliver(email) { … } }` (a
 * subclass may narrow `provider` to its own literal or the product's provider union).
 * **Where to use:** the product binds one transport (Resend in `@kit/resend`, a local inbox in development).
 * **Design:** DIP — products depend on this port, never on a provider SDK; LSP — every transport answers the same
 * receipt and errors; OCP — a new provider is a new subclass.
 */
export abstract class EmailTransport {
	/** The provider's name, for logs. */
	public abstract readonly provider: string;

	/**
	 * Hands the email to the provider; resolves once the provider accepted it.
	 *
	 * **How to use:** `const receipt = await transport.deliver(email);`.
	 * **Where to use:** the product's delivery step.
	 * **Design:** Template — each provider implements it.
	 */
	public abstract deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt>;
}

/** The two ways out of a marketing or digest email (ADR 070). */
export interface EmailUnsubscribeLinks {
	/** The web page a person opens from the footer link. */
	readonly pageUrl: string;
	/** The RFC 8058 endpoint a mail client POSTs `List-Unsubscribe=One-Click` to. */
	readonly oneClickUrl: string;
}

/**
 * The RFC 8058 one-click unsubscribe headers for a message with unsubscribe links (none for a transactional one).
 *
 * **How to use:** `headers: listUnsubscribeHeaders(template.unsubscribeLinks())`.
 * **Where to use:** building an `OutboundEmail` from a template.
 * **Design:** SRP — one standard's headers, pure.
 */
export function listUnsubscribeHeaders(links: EmailUnsubscribeLinks | null): Readonly<Record<string, string>> {
	return links === null ? {} : { "List-Unsubscribe": `<${links.oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}
