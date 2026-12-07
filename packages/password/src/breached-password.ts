import { createHash } from "node:crypto";

import {
	forVendor,
	VendorApi,
	VendorCallOptionsSchema,
	VendorFacade,
	VendorRetryOptionsSchema,
	vendorHttpClientLayer,
	type VendorCallError,
	type VendorEndpoint,
} from "@kit/effect";
import { Effect, type Layer } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";
import { z } from "zod";

/**
 * Whether a password appears in a known data breach. `clear` and `breached` are answers; `unavailable` means the
 * check could not be made (the service did not answer) and `skipped` that it is switched off. Only `breached` should
 * refuse a password: the check fails open, so an outage of the breach service never locks anyone out.
 */
export type BreachedPasswordVerdict = "breached" | "clear" | "unavailable" | "skipped";

/** Have I Been Pwned's Pwned Passwords API host (k-anonymity range search). */
export const HIBP_BASE_URL = "https://api.pwnedpasswords.com";
/** How long a sign-up may wait for the answer before the check fails open. */
export const HIBP_TIMEOUT_MS = 2_500;
/** Characters of the SHA-1 sent; the other 35 are matched locally against the answer. */
const HASH_PREFIX_LENGTH = 5;
/** One answer line: the hash suffix and how many breaches it appears in (padding lines have count 0). */
const RANGE_LINE = /^(?<suffix>[0-9A-F]{35}):(?<count>\d+)$/u;

/**
 * Checks a new password against known breaches.
 *
 * **How to use:** `if ((await check.check(password)) === "breached") refuse();`.
 * **Where to use:** sign-up, password change and reset.
 * **Design:** DIP — products depend on this port; OCP — another breach source is another subclass.
 */
export abstract class BreachedPasswordCheck {
	/**
	 * The verdict for one password; never rejects.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** before a password is stored.
	 * **Design:** Template — each source implements it.
	 */
	public abstract check(password: string): Promise<BreachedPasswordVerdict>;
}

/**
 * The check switched off: every password is `skipped`.
 *
 * **How to use:** `new SkippedBreachedPasswordCheck()`.
 * **Where to use:** offline development, air-gapped deployments.
 * **Design:** Null Object.
 */
export class SkippedBreachedPasswordCheck extends BreachedPasswordCheck {
	/**
	 * Answers `skipped`.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** Null Object — no effect.
	 */
	public check(): Promise<BreachedPasswordVerdict> {
		return Promise.resolve("skipped");
	}
}

/**
 * A password's SHA-1 split for a range search: the 5-character prefix that is sent and the 35-character suffix that
 * is looked up locally (uppercase hex).
 *
 * **How to use:** `const { prefix, suffix } = rangeQueryOf(password);`.
 * **Where to use:** any k-anonymity range check.
 * **Design:** SRP — one split, pure.
 */
export function rangeQueryOf(password: string): { readonly prefix: string; readonly suffix: string } {
	const digest = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
	return { prefix: digest.slice(0, HASH_PREFIX_LENGTH), suffix: digest.slice(HASH_PREFIX_LENGTH) };
}

/**
 * Whether a range answer lists `suffix` with a count above zero (padding lines count zero).
 *
 * **How to use:** `breachedIn(answerText, suffix)`.
 * **Where to use:** reading a range answer.
 * **Design:** SRP — one parse, pure; a fresh pattern per line.
 */
export function breachedIn(rangeAnswer: string, suffix: string): boolean {
	return rangeAnswer.split(/\r?\n/u).some((line: string): boolean => {
		const groups = RANGE_LINE.exec(line.trim())?.groups;
		return groups?.suffix === suffix && Number(groups.count) > 0;
	});
}

/** The range API's options: its call policy, failing open fast by default (2.5 s, no retries). */
export const HibpOptionsSchema = VendorCallOptionsSchema.extend({
	timeoutMs: z.number().int().positive().default(HIBP_TIMEOUT_MS),
	retry: VendorRetryOptionsSchema.default({ attempts: 0, baseDelayMs: 1 }),
});
export type HibpOptionsInput = z.input<typeof HibpOptionsSchema>;

/**
 * Pwned Passwords' range search as an Effect program (decision E1). `Add-Padding` is always asked for, so the answer's
 * size gives nothing away.
 *
 * **How to use:** `client.run((api) => api.range("21BD1"))` ({@link HibpClient}).
 * **Where to use:** {@link HibpBreachedPasswordCheck}.
 * **Design:** Inheritance — policy and sending from `VendorApi`; SRP — one operation.
 */
export class HibpApi extends VendorApi {
	/**
	 * Keeps the policy.
	 *
	 * **How to use:** built by {@link HibpClient}.
	 * **Where to use:** inside the kit.
	 * **Design:** DIP — the policy is injected.
	 */
	public constructor(options: z.output<typeof HibpOptionsSchema>) {
		super("hibp", options);
	}

	/**
	 * Every breached hash suffix under a 5-character prefix, as text (`SUFFIX:COUNT` lines). `GET /range/{prefix}`.
	 *
	 * **How to use:** `api.range(prefix)`.
	 * **Where to use:** the breach check.
	 * **Design:** SRP — shapes one request.
	 */
	public range(prefix: string): Effect.Effect<string, VendorCallError, HttpClient.HttpClient> {
		return this.text("range", HttpClientRequest.get(`/range/${encodeURIComponent(prefix)}`));
	}
}

/**
 * The fixed request shaping of the range API.
 *
 * **Design:** SRP — host and padding header in one place.
 */
function hibpEndpoint(): VendorEndpoint {
	return { baseUrl: HIBP_BASE_URL, headers: { "add-padding": "true" } };
}

/**
 * The Promise face of the range API.
 *
 * **How to use:** `new HibpClient()` (2.5 s, no retries) or `new HibpClient(options, transport)`.
 * **Where to use:** {@link HibpBreachedPasswordCheck}; anything else that needs the raw range.
 * **Design:** Inheritance — running and disposal from `VendorFacade`; DIP — the transport is injectable.
 */
export class HibpClient extends VendorFacade<HibpApi> {
	/**
	 * Validates the options and builds the API and its HTTP layer.
	 *
	 * **How to use:** `new HibpClient({}, scriptedHttpClient(…).layer)` in tests.
	 * **Where to use:** once per process.
	 * **Design:** DIP — the transport defaults to Node's client.
	 */
	public constructor(input: HibpOptionsInput = {}, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		const endpoint = hibpEndpoint();
		super(new HibpApi(HibpOptionsSchema.parse(input)), transport === null ? vendorHttpClientLayer(endpoint) : forVendor(transport, endpoint));
	}
}

/**
 * Have I Been Pwned's k-anonymity check: only the first 5 characters of the password's SHA-1 leave the server; the
 * rest is matched locally. Any failure is `unavailable` (reported to `onUnavailable` for the log).
 *
 * **How to use:** `new HibpBreachedPasswordCheck(new HibpClient(), (reason) => log.warn(reason))`.
 * **Where to use:** where the product binds its breach check in deployed environments.
 * **Design:** Inheritance / LSP — a drop-in `BreachedPasswordCheck`; DIP — client and reporter are injected; it
 * never rejects.
 */
export class HibpBreachedPasswordCheck extends BreachedPasswordCheck {
	/**
	 * Keeps the client and the reporter of failures.
	 *
	 * **How to use:** `new HibpBreachedPasswordCheck(client, onUnavailable)`.
	 * **Where to use:** once, where the product binds its check.
	 * **Design:** DIP — both are injected.
	 */
	public constructor(
		private readonly _client: HibpClient,
		private readonly _onUnavailable: (reason: string) => void = (): void => undefined,
	) {
		super();
	}

	/**
	 * Asks for the password's range and looks for its suffix.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** SRP — composes the split, the call and the lookup; fails open.
	 */
	public check(password: string): Promise<BreachedPasswordVerdict> {
		const { prefix, suffix } = rangeQueryOf(password);
		return this._client.run((api) =>
			api.range(prefix).pipe(
				Effect.match({
					onSuccess: (answer: string): BreachedPasswordVerdict => (breachedIn(answer, suffix) ? "breached" : "clear"),
					onFailure: (error: VendorCallError): BreachedPasswordVerdict => {
						this._onUnavailable(error._tag === "VendorRejectedError" || error._tag === "VendorServerError" ? `HTTP ${String(error.status)}` : error._tag);
						return "unavailable";
					},
				}),
			),
		);
	}
}
