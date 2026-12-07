// Which request headers the received-webhook log keeps. An allowlist, not a denylist: a header is kept only when it
// is named, so a provider adding a new credential header can never leak it into the log. Never keep a signature
// header, `authorization` or `cookie`. The full redacted header set belongs in the request's HTTP audit row.

import type { InboundWebhookHeaders } from "@kit/signature";

import { RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH, type ReceivedWebhookHeaders } from "../contracts/received";

/** The headers worth keeping from any provider: the body's type and size, the sender, and Standard Webhooks' / Svix's ids. */
export const STANDARD_KEPT_WEBHOOK_HEADERS: readonly string[] = [
	"content-type",
	"content-length",
	"user-agent",
	"webhook-id",
	"webhook-timestamp",
	"svix-id",
	"svix-timestamp",
];

/** Ends a value cut to its budget. */
const TRUNCATION_MARK = "…";

/**
 * The allowlisted headers of a request, in the allowlist's order, each value cut to its budget.
 *
 * **How to use:** `keptHeaders(request.headers, [...STANDARD_KEPT_WEBHOOK_HEADERS, "x-provider-id"])`.
 * **Where to use:** the receiver, before a received webhook is logged.
 * **Design:** allowlist filter (secure by default: an unnamed header never reaches the log).
 */
export function keptHeaders(headers: InboundWebhookHeaders, allowlist: readonly string[]): ReceivedWebhookHeaders {
	const kept: Record<string, string> = {};
	for (const name of allowlist) {
		const value = headers[name];
		if (value !== undefined) {
			kept[name] =
				value.length > RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH
					? `${value.slice(0, RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH - TRUNCATION_MARK.length)}${TRUNCATION_MARK}`
					: value;
		}
	}
	return kept;
}
