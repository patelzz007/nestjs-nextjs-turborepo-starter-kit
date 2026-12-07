import type { OnApplicationBootstrap } from "@nestjs/common";
import { MailpitEmailTransport as KitMailpitEmailTransport } from "@kit/email";

import type { EmailProvider } from "../../../../../config/api-env.fields";
import type { EmailConfig } from "../../../../../config/api-config.schema";
import type { LogService } from "@kit/logging";
import { EmailTransport, type EmailDeliveryReceipt, type OutboundEmail } from "./email-transport";

export { MAILPIT_EMAIL_LOG_ID_HEADER } from "@kit/email";

/**
 * Delivers into a local Mailpit inbox through `@kit/email` (`EMAIL_PROVIDER=mailpit`, local development only —
 * refused on any deployed environment at boot). Nothing leaves the machine; the web inbox and its HTTP API
 * (`pnpm mail:latest`) let a developer — or an AI agent driving the app — read one-time codes and links.
 *
 * Mailpit has no idempotency keys: a retry after a timeout can store a second copy. That is harmless in a local inbox
 * and the reason this transport is never allowed where real recipients exist.
 */
export class MailpitEmailTransport extends EmailTransport implements OnApplicationBootstrap {
	public readonly provider: EmailProvider = "mailpit";
	private readonly mailpit: KitMailpitEmailTransport;

	public constructor(
		private readonly config: EmailConfig,
		private readonly logService: LogService,
	) {
		super();
		this.mailpit = new KitMailpitEmailTransport({ baseUrl: config.mailpitUrl, timeoutMs: config.timeoutMs, startHint: "start it with `pnpm mailpit`" });
	}

	/** Warn once at boot when Mailpit is not running — every send would fail until it is started. */
	public async onApplicationBootstrap(): Promise<void> {
		if (this.config.mode !== "send") {
			return;
		}
		if (!(await this.mailpit.isReachable())) {
			this.logService.warn(
				`EMAIL_PROVIDER=mailpit but no Mailpit answers at ${this.mailpit.baseUrl} — emails will fail until it runs. Start it with \`pnpm mailpit\` (the Docker service, also started by \`pnpm docker:up\`), or set EMAIL_PROVIDER=resend.`,
				{ context: "MailpitEmailTransport" },
			);
		}
	}

	public async deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt> {
		const { providerMessageId } = await this.mailpit.deliver(email);
		return { providerMessageId, resendId: null };
	}
}
