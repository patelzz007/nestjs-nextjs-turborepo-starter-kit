import type { OnModuleDestroy } from "@nestjs/common";
import { ResendClient, ResendEmailTransport as KitResendEmailTransport } from "@kit/resend";
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";

import type { EmailProvider } from "../../../../../config/api-env.fields";
import { EMAIL_LOG_ID_TAG } from "../../../domain/value-objects/email-log-id-tag.value-object";
import { EmailTransport, EmailTransportError, type EmailDeliveryReceipt, type OutboundEmail } from "./email-transport";

/** What the Resend transport is built from. */
export interface ResendEmailTransportSettings {
	/** `null` when RESEND_API_KEY is unset — only allowed with EMAIL_MODE=log-only/noop (enforced at boot). */
	readonly apiKey: string | null;
	/** One call's time limit (`EMAIL_TIMEOUT_MS`). */
	readonly timeoutMs: number;
}

/**
 * Delivers through `@kit/resend` — the provider of every deployed environment. Each call carries the email log id as
 * Resend's idempotency key (`email-log/<id>`) and as the `email_log_id` tag, so a retry after a timeout replays the
 * original result instead of sending twice, and a webhook finds its row before the send returned.
 *
 * The kit's own retries are off: `EmailSenderService` owns the timeout, and the job queue owns the retries and their
 * back-off, so one failed attempt is one recorded attempt.
 */
export class ResendEmailTransport extends EmailTransport implements OnModuleDestroy {
	public readonly provider: EmailProvider = "resend";
	private readonly client: ResendClient | null;
	private readonly kitTransport: KitResendEmailTransport | null;

	/** Builds the kit's client and transport; `transport` replaces Node's HTTP client (tests pass a scripted one). */
	public constructor(settings: ResendEmailTransportSettings, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		super();
		this.client = settings.apiKey === null ? null : new ResendClient({ apiKey: settings.apiKey, timeoutMs: settings.timeoutMs, retry: { attempts: 0 } }, transport);
		this.kitTransport = this.client === null ? null : new KitResendEmailTransport(this.client, { logIdTag: EMAIL_LOG_ID_TAG });
	}

	public async deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt> {
		if (this.kitTransport === null) {
			// Unreachable in a valid deployment: EMAIL_MODE=send with EMAIL_PROVIDER=resend requires RESEND_API_KEY at boot.
			throw new EmailTransportError("RESEND_API_KEY is not configured — set it, or use EMAIL_PROVIDER=mailpit / EMAIL_MODE=log-only", "rejected");
		}
		const { providerMessageId } = await this.kitTransport.deliver(email);
		return { providerMessageId, resendId: providerMessageId };
	}

	/** Releases the HTTP connection pool on shutdown. */
	public async onModuleDestroy(): Promise<void> {
		await this.client?.dispose();
	}
}
