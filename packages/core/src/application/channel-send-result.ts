/**
 * What one attempt to deliver a message on a channel (SMS, push) came to. `@kit/sms` and `@kit/push` senders answer
 * it, so a product's delivery step handles every channel the same way.
 *
 * - `sent` — the provider accepted it (its own message id kept for support);
 * - `invalid-destination` — the address will never work again (an uninstalled app, an unregistered token, a number
 *   that cannot take SMS): stop using it;
 * - `failed` — it did not go out; `retryable` says whether trying again later can help;
 * - `disabled` — the channel (or this platform of it) is switched off: nothing was attempted.
 */
export type ChannelSendResult =
	| { readonly kind: "sent"; readonly providerMessageId: string }
	| { readonly kind: "invalid-destination"; readonly error: string }
	| { readonly kind: "failed"; readonly retryable: boolean; readonly error: string }
	| { readonly kind: "disabled" };
