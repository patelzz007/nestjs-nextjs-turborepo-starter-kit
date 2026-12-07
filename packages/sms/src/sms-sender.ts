import type { ChannelSendResult } from "@kit/core";

/** One SMS to one phone. */
export interface SmsMessage {
	/** The product's id for this delivery: logged, and the reference a local preview is filed under. */
	readonly deliveryId: string;
	/** The phone number in E.164 (`+60123456789`). */
	readonly to: string;
	readonly text: string;
}

/**
 * Sends one SMS through one provider and answers a `ChannelSendResult`; it never rejects for a provider failure.
 *
 * **How to use:** `class AcmeSmsSender extends SmsSender { readonly provider = "acme"; readonly live = true; send(m) { … } }`.
 * **Where to use:** the product binds one sender (Twilio in `@kit/twilio`, a local preview, or switched off).
 * **Design:** DIP — products depend on this port, never on a provider; LSP — every sender answers the same outcomes;
 * OCP — a new provider is a new subclass.
 */
export abstract class SmsSender {
	/** The provider's name, for logs and the delivery record. */
	public abstract readonly provider: string;
	/** Whether a send reaches a real phone (false for a preview or a disabled channel). */
	public abstract readonly live: boolean;

	/**
	 * Sends the SMS.
	 *
	 * **How to use:** `const outcome = await sender.send({ deliveryId, to, text });`.
	 * **Where to use:** the product's SMS delivery step.
	 * **Design:** Template — each provider implements it.
	 */
	public abstract send(message: SmsMessage): Promise<ChannelSendResult>;
}

/**
 * The SMS channel switched off: every send answers `disabled` and nothing leaves the process.
 *
 * **How to use:** `new DisabledSmsSender()`.
 * **Where to use:** a deployment without an SMS provider (the product records the message as suppressed).
 * **Design:** Null Object — the off switch is a sender, so callers never branch on "is SMS configured?".
 */
export class DisabledSmsSender extends SmsSender {
	public readonly provider: string = "none";
	public readonly live: boolean = false;

	/**
	 * Answers `disabled`.
	 *
	 * **How to use:** `await sender.send(message)`.
	 * **Where to use:** through the port.
	 * **Design:** Null Object — no effect.
	 */
	public send(): Promise<ChannelSendResult> {
		return Promise.resolve({ kind: "disabled" });
	}
}
