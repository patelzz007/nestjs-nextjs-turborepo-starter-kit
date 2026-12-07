import { EmailTransport as KitEmailTransport, type EmailDeliveryReceipt as KitEmailDeliveryReceipt, type OutboundEmail } from "@kit/email";

import type { EmailProvider } from "../../../../../config/api-env.fields";

// The port, the email and the failure kinds come from `@kit/email`; the application narrows the provider to the ones
// `EMAIL_PROVIDER` can select and adds the Resend id its email log stores.
export { EmailTransportError, type EmailTransportFailureKind, type OutboundEmail, type OutboundEmailAttachment } from "@kit/email";

/** What a provider returns for an accepted email. */
export interface EmailDeliveryReceipt extends KitEmailDeliveryReceipt {
	/** Set only by Resend — stored on the email log row so delivery webhooks can match it. */
	readonly resendId: string | null;
}

/**
 * Delivers one rendered email through one provider: `@kit/email`'s port, narrowed to the application's providers.
 * Implementations translate every provider failure into an `EmailTransportError`; the timeout, retries and
 * email-log bookkeeping stay in `EmailSenderService`.
 */
export abstract class EmailTransport extends KitEmailTransport {
	public abstract override readonly provider: EmailProvider;

	/** Hand the email to the provider. Resolves once the provider accepted it. */
	public abstract override deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt>;
}
