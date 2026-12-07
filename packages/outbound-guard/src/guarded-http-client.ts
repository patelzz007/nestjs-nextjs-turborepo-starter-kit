// ============================================
// guarded-http-client.ts — POST to an untrusted URL, SSRF-safe
// ============================================
// One request to an address a tenant or user typed. The URL passes `checkOutboundUrl` first; then the
// connection resolves the host through a guarded lookup: every address DNS returns must be allowed, and the
// socket connects to exactly that checked address (no second lookup an attacker's DNS could answer
// differently — DNS rebinding). Redirects are never followed (a 3xx is just the answer), the whole exchange
// has a deadline, and at most `maxResponseBytes` of the answer are read.
//
// Design: Facade (`GuardedHttpClient.post` — one call, every outcome a result value, never a throw); Decorator over
// DNS (`createGuardedLookup` wraps a resolver with the address policy); DIP — the resolver and the clock are injected
// ports, so tests script DNS and time.

import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import { request as httpRequest, type ClientRequest, type IncomingMessage, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";

import { CaughtValueSchema, caughtValueError } from "@kit/core/contracts";

import { checkOutboundUrl, HTTPS_PROTOCOL, isAllowedOutboundAddress, type OutboundRefusalReason, type OutboundTargetPolicy } from "./outbound-target-policy";

/** Resolves every address of a host name (`dns.lookup` with `all: true`). */
export type HostResolver = (hostname: string) => Promise<readonly LookupAddress[]>;

/** `dns.lookup` asked for every address of a host, in the order the system resolver gave them. */
export type LookupAll = (
	hostname: string,
	options: { readonly all: true; readonly order: "verbatim" },
	callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

/**
 * A {@link HostResolver} over a callback-style `lookup`.
 *
 * **How to use:** `lookupHostResolver(dns.lookup)` (the default), or a scripted lookup in tests.
 * **Where to use:** when constructing a {@link GuardedHttpClient} with a non-system resolver.
 * **Design:** Adapter (callback → promise).
 */
export function lookupHostResolver(lookup: LookupAll): HostResolver {
	return (hostname: string): Promise<readonly LookupAddress[]> =>
		new Promise<readonly LookupAddress[]>((resolve, reject): void => {
			lookup(hostname, { all: true, order: "verbatim" }, (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]): void => {
				if (error !== null) {
					reject(error);
					return;
				}
				resolve(addresses);
			});
		});
}

/** The system resolver: the same one Node's own connections use. */
export const SYSTEM_HOST_RESOLVER: HostResolver = lookupHostResolver(dnsLookup);

/**
 * A host resolved to an address the policy refuses: thrown from the lookup, so the connection never opens.
 *
 * **How to use:** `error instanceof OutboundAddressBlockedError` to tell a refusal from a network failure.
 * **Where to use:** callers of `createGuardedLookup` outside this client (the client maps it to a `refused` result).
 * **Design:** Typed error (carries the host and the refused address).
 */
export class OutboundAddressBlockedError extends Error {
	/** The host that was looked up. */
	public readonly hostname: string;

	/** The address that was refused. */
	public readonly address: string;

	/**
	 * Names the host and the refused address.
	 *
	 * **How to use:** thrown by the guarded lookup; a caller only reads `hostname` and `address`.
	 * **Where to use:** inside `createGuardedLookup`.
	 * **Design:** Value-carrying error.
	 */
	public constructor(hostname: string, address: string) {
		super(`${hostname} resolves to ${address}, a private, local or reserved address`);
		this.name = "OutboundAddressBlockedError";
		this.hostname = hostname;
		this.address = address;
	}
}

/**
 * No answer within the deadline.
 *
 * **Design:** Typed error, mapped to a `timed_out` result.
 */
class OutboundTimeoutError extends Error {
	/**
	 * Names the deadline.
	 *
	 * **Design:** Value-carrying error.
	 */
	public constructor(timeoutMs: number) {
		super(`No answer within ${String(timeoutMs)} ms`);
		this.name = "OutboundTimeoutError";
	}
}

/**
 * A host with no address of the wanted family.
 *
 * **Design:** Typed error, mapped to a `failed` result.
 */
class OutboundHostNotFoundError extends Error {
	/**
	 * Names the host.
	 *
	 * **Design:** Value-carrying error.
	 */
	public constructor(hostname: string) {
		super(`${hostname} has no address`);
		this.name = "OutboundHostNotFoundError";
	}
}

/**
 * A `net` lookup that refuses a host when ANY of its addresses is not allowed (a mixed answer is how a rebinding attack
 * hides a private address behind a public one), and otherwise hands the connection the checked addresses.
 *
 * **How to use:** `{ lookup: createGuardedLookup(policy, resolver), agent: false }` in `http(s).request` options.
 * **Where to use:** any outbound connection to an untrusted host (the client below uses it).
 * **Design:** Decorator over the resolver (adds the address policy); fail closed.
 */
export function createGuardedLookup(policy: OutboundTargetPolicy, resolver: HostResolver): LookupFunction {
	return (hostname: string, options: LookupOptions, callback: (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void): void => {
		resolver(hostname)
			.then((addresses: readonly LookupAddress[]): void => {
				const blocked = addresses.find((entry: LookupAddress): boolean => !isAllowedOutboundAddress(entry.address, policy));
				if (blocked !== undefined) {
					callback(new OutboundAddressBlockedError(hostname, blocked.address), "");
					return;
				}
				const wanted = options.family === undefined || options.family === 0 ? addresses : addresses.filter((entry: LookupAddress): boolean => entry.family === options.family);
				const [first] = wanted;
				if (first === undefined) {
					callback(new OutboundHostNotFoundError(hostname), "");
					return;
				}
				if (options.all === true) {
					callback(null, [...wanted]);
					return;
				}
				callback(null, first.address, first.family);
			})
			.catch((error: unknown): void => {
				callback(caughtValueError(CaughtValueSchema.safeParse(error).data), "");
			});
	};
}

/** One POST. Header names and values are the caller's own (never user input). */
export interface OutboundPostRequest {
	/** The untrusted URL. */
	readonly url: string;
	/** The request body. */
	readonly body: string;
	/** The caller's headers (`content-length` is set by the client). */
	readonly headers: Readonly<Record<string, string>>;
	/** Deadline for the whole exchange (connect, send, answer). */
	readonly timeoutMs: number;
	/** At most this much of the answer is read; the rest is dropped. */
	readonly maxResponseBytes: number;
}

/** What came of one POST. */
export type OutboundPostResult =
	/** The endpoint answered (any status, 3xx included: redirects are not followed). */
	| { readonly kind: "answered"; readonly status: number; readonly bodyExcerpt: string; readonly durationMs: number }
	/** The URL or an address it resolves to is not allowed: nothing was sent. */
	| { readonly kind: "refused"; readonly reason: OutboundRefusalReason; readonly message: string; readonly durationMs: number }
	/** No answer within the deadline. */
	| { readonly kind: "timed_out"; readonly message: string; readonly durationMs: number }
	/** The connection failed (DNS, refused, reset, TLS). */
	| { readonly kind: "failed"; readonly message: string; readonly durationMs: number };

/** How one exchange ended: an answer read (up to the byte cap), or the error that ended it. */
export type RequestSettled = { readonly kind: "answered"; readonly status: number; readonly bodyExcerpt: string } | { readonly kind: "error"; readonly error: Error };

/** The part of an HTTP answer {@link readAnswer} reads (an `IncomingMessage`). */
export interface AnswerStream {
	/** Always set on a client's answer; Node types it optional because server requests share the class. */
	readonly statusCode?: number | undefined;
	/** Subscribes to body chunks. */
	on(event: "data", listener: (chunk: Buffer) => void): object;
	/** Subscribes to the end of the body or a failure. */
	on(event: "end" | "error", listener: () => void): object;
	/** Drops the connection. */
	destroy(): object;
}

/**
 * Reads `response` into `settle`: at most `maxResponseBytes` of its body, then the connection is dropped. An answer
 * that ends early (or fails mid-body) settles with what arrived.
 *
 * **How to use:** in an `http.request` response callback: `readAnswer(response, cap, settle)`.
 * **Where to use:** the client below; any capped read of an untrusted answer.
 * **Design:** Pure stream consumer with a bounded buffer (no unbounded memory from a hostile server).
 */
export function readAnswer(response: AnswerStream, maxResponseBytes: number, settle: (outcome: RequestSettled) => void): void {
	const chunks: Buffer[] = [];
	let received = 0;
	const finish = (): void => {
		const status = response.statusCode;
		settle(
			status === undefined
				? { kind: "error", error: new Error("The answer had no HTTP status") }
				: { kind: "answered", status, bodyExcerpt: Buffer.concat(chunks).toString("utf8") },
		);
	};
	response.on("data", (chunk: Buffer): void => {
		const room = maxResponseBytes - received;
		if (room > 0) {
			chunks.push(chunk.subarray(0, room));
		}
		received += chunk.length;
		if (received >= maxResponseBytes) {
			finish();
			response.destroy();
		}
	});
	response.on("end", finish);
	response.on("error", finish);
}

/** A monotonic clock in milliseconds (durations only). */
export type MonotonicClock = () => number;

/**
 * The default clock: `performance.now()` (monotonic, so a wall-clock change never skews a duration).
 *
 * **Design:** Default implementation of the {@link MonotonicClock} port.
 */
const MONOTONIC_CLOCK: MonotonicClock = (): number => performance.now();

/**
 * POSTs to untrusted URLs under an {@link OutboundTargetPolicy}. Never throws: every outcome is a result.
 *
 * **How to use:** `new GuardedHttpClient({ allowLoopback: false }).post({ url, body, headers, timeoutMs, maxResponseBytes })`,
 * then switch on `result.kind`.
 * **Where to use:** webhook delivery, URL previews, any call to an address a tenant or user typed.
 * **Design:** Facade over the URL check, the guarded lookup and the capped read; DIP (resolver and clock injected).
 */
export class GuardedHttpClient {
	private readonly _policy: OutboundTargetPolicy;

	private readonly _now: MonotonicClock;

	private readonly _lookup: LookupFunction;

	/**
	 * Binds the policy, the resolver (system DNS by default) and the clock.
	 *
	 * **How to use:** pass a scripted resolver / clock in tests.
	 * **Where to use:** once per policy (the client is stateless between calls).
	 * **Design:** Constructor injection (DIP).
	 */
	public constructor(policy: OutboundTargetPolicy, resolver: HostResolver = SYSTEM_HOST_RESOLVER, now: MonotonicClock = MONOTONIC_CLOCK) {
		this._policy = policy;
		this._now = now;
		this._lookup = createGuardedLookup(policy, resolver);
	}

	/**
	 * Sends one POST and reports how it ended: answered, refused (nothing sent), timed out or failed.
	 *
	 * **How to use:** `const result = await client.post(request)`.
	 * **Where to use:** wherever an untrusted URL is called.
	 * **Design:** Template of steps (check → send → classify the failure), each outcome a value.
	 */
	public async post(request: OutboundPostRequest): Promise<OutboundPostResult> {
		const startedAt = this._now();
		const elapsed = (): number => Math.max(0, Math.round(this._now() - startedAt));
		const checked = checkOutboundUrl(request.url, this._policy);
		if (!checked.ok) {
			return { kind: "refused", reason: checked.reason, message: checked.message, durationMs: elapsed() };
		}
		const settled = await this.send(checked.url, request);
		if (settled.kind === "answered") {
			return { ...settled, durationMs: elapsed() };
		}
		const { error } = settled;
		if (error instanceof OutboundAddressBlockedError) {
			return { kind: "refused", reason: "address_not_allowed", message: error.message, durationMs: elapsed() };
		}
		if (error instanceof OutboundTimeoutError) {
			return { kind: "timed_out", message: error.message, durationMs: elapsed() };
		}
		return { kind: "failed", message: error.message, durationMs: elapsed() };
	}

	/**
	 * The exchange itself: a fresh connection through the guarded lookup, the deadline, the capped read.
	 *
	 * **Design:** Settles exactly once (first of answer, error or deadline).
	 */
	private send(url: URL, request: OutboundPostRequest): Promise<RequestSettled> {
		return new Promise<RequestSettled>((resolve): void => {
			let isSettled = false;
			const settle = (outcome: RequestSettled): void => {
				if (!isSettled) {
					isSettled = true;
					clearTimeout(deadline);
					resolve(outcome);
				}
			};
			const options: RequestOptions = {
				method: "POST",
				headers: { ...request.headers, "content-length": String(Buffer.byteLength(request.body)) },
				lookup: this._lookup,
				// A fresh connection per request: a pooled socket would skip the guarded lookup.
				agent: false,
			};
			const onResponse = (response: IncomingMessage): void => {
				readAnswer(response, request.maxResponseBytes, settle);
			};
			const outgoing: ClientRequest = url.protocol === HTTPS_PROTOCOL ? httpsRequest(url, options, onResponse) : httpRequest(url, options, onResponse);
			const deadline = setTimeout((): void => {
				const timeout = new OutboundTimeoutError(request.timeoutMs);
				settle({ kind: "error", error: timeout });
				outgoing.destroy(timeout);
			}, request.timeoutMs);
			outgoing.on("error", (error: Error): void => {
				settle({ kind: "error", error });
			});
			outgoing.end(request.body);
		});
	}
}
