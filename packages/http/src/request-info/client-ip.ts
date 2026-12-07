// ============================================
// request-info/client-ip.ts — THE client-IP resolution behind trusted proxies
// ============================================
// One rule for every reader of "who is calling" (audit rows, session devices, Fastify's `request.ip`, rate-limit
// trackers):
//
//   - No trusted proxies configured (the default): the client IP is the TCP peer. Forwarding headers are ignored
//     entirely, because any client can send them.
//   - Trusted proxies configured: walk from the TCP peer back through `X-Forwarded-For` (right to left) and take the
//     first address that is NOT a trusted proxy. A client can prepend whatever it likes to `X-Forwarded-For`; it can
//     never make an untrusted hop look trusted. These are the semantics of Fastify's `trustProxy` (proxy-addr).
//
// `cf-connecting-ip` / `x-real-ip` are deliberately NOT read: cloudflared and reverse proxies also set
// `X-Forwarded-For`, which is resolved above with the trust boundary enforced.
//
// Design: Value Object (`TrustedProxies`, compiled once, immutable); pure functions for normalising and resolving;
// the config schema validates at the boundary so a spoofable "trust everyone" setting can never start.

import { BlockList, isIP } from "node:net";

import { z } from "zod";

/** Named address ranges accepted in a trusted-proxy list (the names proxy-addr / Fastify use). */
const TRUSTED_PROXY_PRESETS: Readonly<Record<"loopback" | "linklocal" | "uniquelocal", readonly string[]>> = {
	loopback: ["127.0.0.0/8", "::1/128"],
	linklocal: ["169.254.0.0/16", "fe80::/10"],
	uniquelocal: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"],
};

const TrustedProxyPresetSchema = z.enum(["loopback", "linklocal", "uniquelocal"]);

/** Largest prefix length per IP family. */
const MAX_PREFIX_BITS_V4 = 32;
const MAX_PREFIX_BITS_V6 = 128;
const IPV4_FAMILY = 4;

/** An IPv4-mapped IPv6 socket address (`::ffff:127.0.0.1`) — compared as its IPv4 form. */
const IPV4_MAPPED_PREFIX = "::ffff:";

/** `address` or `address/prefix` (a prefix of one to three digits); anything else is not a range. */
const PROXY_RANGE_PATTERN = /^(?<address>[^/]+)(?:\/(?<prefix>\d{1,3}))?$/;
const ProxyRangeGroupsSchema = z.object({ address: z.string(), prefix: z.string().optional() });

/**
 * True for one trusted-proxy entry: a preset name, an IP address, or `address/prefix` with a prefix the family allows.
 *
 * **Design:** Pure predicate used by the config schema.
 */
function isTrustedProxyEntry(entry: string): boolean {
	if (TrustedProxyPresetSchema.safeParse(entry).success) {
		return true;
	}
	const range = ProxyRangeGroupsSchema.safeParse(PROXY_RANGE_PATTERN.exec(entry)?.groups);
	if (!range.success) {
		return false;
	}
	const family: number = isIP(range.data.address);
	if (family === 0) {
		return false;
	}
	if (range.data.prefix === undefined) {
		return true;
	}
	return Number(range.data.prefix) <= (family === IPV4_FAMILY ? MAX_PREFIX_BITS_V4 : MAX_PREFIX_BITS_V6);
}

/** Values that mean "trust no proxy". */
const TRUST_NO_PROXY_VALUES: ReadonlySet<string> = new Set<string>(["", "0", "false", "off"]);
/** Values that used to mean "trust every peer" — refused: that makes `X-Forwarded-For` spoofable. */
const TRUST_ANY_PROXY_VALUES: ReadonlySet<string> = new Set<string>(["1", "true", "on", "*"]);

/**
 * A trusted-proxy setting (e.g. a `TRUST_PROXY` environment variable): unset/`0`/`false`/`off` → trust no proxy (the
 * client IP is the TCP peer); otherwise a comma-separated list of the proxies in front of the service — IPs, CIDRs
 * (`10.0.0.0/8`) or `loopback` / `linklocal` / `uniquelocal`. "Trust everything" (`1`/`true`) is rejected. Parses to
 * the list `TrustedProxies` takes.
 */
export const TrustProxyEnvSchema = z
	.string()
	.optional()
	.transform((raw: string | undefined): string => (raw ?? "").trim())
	.superRefine((value: string, context): void => {
		if (TRUST_ANY_PROXY_VALUES.has(value.toLowerCase())) {
			context.addIssue({
				code: "custom",
				message: "must list the trusted proxies (IPs, CIDRs, or loopback/linklocal/uniquelocal) — trusting every peer would let any client spoof its IP",
			});
			return;
		}
		if (TRUST_NO_PROXY_VALUES.has(value.toLowerCase())) {
			return;
		}
		const invalid: string[] = value
			.split(",")
			.map((entry: string): string => entry.trim())
			.filter((entry: string): boolean => !isTrustedProxyEntry(entry));
		if (invalid.length > 0) {
			context.addIssue({ code: "custom", message: `has invalid entries: ${invalid.join(", ")} (expected IPs, CIDRs, or loopback/linklocal/uniquelocal)` });
		}
	})
	.transform((value: string): readonly string[] =>
		TRUST_NO_PROXY_VALUES.has(value.toLowerCase())
			? []
			: value
					.split(",")
					.map((entry: string): string => entry.trim())
					.filter((entry: string): boolean => entry.length > 0),
	);

/**
 * Normalises a socket / header address for matching (`::ffff:a.b.c.d` → `a.b.c.d`; anything else trimmed).
 *
 * **How to use:** `normalizeAddress(request.ip)` before comparing or storing an address.
 * **Where to use:** rate-limit keys, audit rows, IP classification.
 * **Design:** Pure function.
 */
export function normalizeAddress(address: string): string {
	const trimmed: string = address.trim();
	const unmapped: string = trimmed.toLowerCase().startsWith(IPV4_MAPPED_PREFIX) ? trimmed.slice(IPV4_MAPPED_PREFIX.length) : trimmed;
	return isIP(unmapped) === IPV4_FAMILY ? unmapped : trimmed;
}

/**
 * The `BlockList` family of a validated address.
 *
 * **Design:** Pure helper.
 */
function addressType(address: string): "ipv4" | "ipv6" {
	return isIP(address) === IPV4_FAMILY ? "ipv4" : "ipv6";
}

/**
 * The configured set of trusted proxies, compiled once.
 *
 * **How to use:** `new TrustedProxies(TrustProxyEnvSchema.parse(env.TRUST_PROXY))`; pass `toFastifyTrustProxy()` to
 * Fastify and the same instance to {@link resolveClientIp}, so both agree.
 * **Where to use:** the bootstrap and the request-context middleware.
 * **Design:** Value Object (immutable after construction); Adapter for Fastify's `trustProxy` option.
 */
export class TrustedProxies {
	/** Whether no proxy is trusted (the client IP is then always the TCP peer). */
	public readonly isEmpty: boolean;

	/** The entries as given (presets unexpanded). */
	public readonly entries: readonly string[];

	private readonly _blockList: BlockList = new BlockList();

	/**
	 * Compiles the entries (presets expand to their ranges).
	 *
	 * **How to use:** pass a list validated by {@link TrustProxyEnvSchema}.
	 * **Where to use:** once per process.
	 * **Design:** Constructor builds the immutable lookup.
	 */
	public constructor(entries: readonly string[]) {
		this.entries = entries;
		this.isEmpty = entries.length === 0;
		for (const entry of entries) {
			const preset = TrustedProxyPresetSchema.safeParse(entry);
			for (const range of preset.success ? TRUSTED_PROXY_PRESETS[preset.data] : [entry]) {
				this.add(range);
			}
		}
	}

	/**
	 * Whether `address` belongs to a trusted proxy (an IPv4-mapped address matches its IPv4 form; a non-address never).
	 *
	 * **How to use:** `proxies.isTrusted(socketAddress)`.
	 * **Where to use:** client-IP resolution and anything else that must know whether a header came from a proxy (e.g.
	 * whether to read CDN geo headers).
	 * **Design:** Query.
	 */
	public isTrusted(address: string): boolean {
		const normalized: string = normalizeAddress(address);
		if (isIP(normalized) === 0) {
			return false;
		}
		return this._blockList.check(normalized, addressType(normalized));
	}

	/**
	 * The value for Fastify's `trustProxy` option — identical semantics (`false` when empty).
	 *
	 * **How to use:** `new FastifyAdapter({ trustProxy: proxies.toFastifyTrustProxy() })`.
	 * **Where to use:** the bootstrap.
	 * **Design:** Adapter.
	 */
	public toFastifyTrustProxy(): false | string[] {
		return this.isEmpty ? false : [...this.entries];
	}

	/**
	 * Adds one validated range or preset range: an address, or `address/prefix`.
	 *
	 * **Design:** Construction helper.
	 */
	private add(range: string): void {
		const slash: number = range.indexOf("/");
		if (slash === -1) {
			this._blockList.addAddress(range, addressType(range));
			return;
		}
		const address: string = range.slice(0, slash);
		this._blockList.addSubnet(address, Number(range.slice(slash + 1)), addressType(address));
	}
}

/**
 * The client IP of one request: the TCP peer, or — through trusted proxies only — the first untrusted address walking
 * `X-Forwarded-For` right to left. A malformed hop ends the trusted chain (the last proxy that handed it over is
 * reported). `undefined` without a socket address.
 *
 * **How to use:** `resolveClientIp(request.socket.remoteAddress, readFirstHeader(request.headers["x-forwarded-for"]), proxies)`.
 * **Where to use:** the request-context middleware (once per request).
 * **Design:** Pure function over the `TrustedProxies` value object.
 */
export function resolveClientIp(socketAddress: string | undefined, forwardedFor: string | undefined, trusted: TrustedProxies): string | undefined {
	if (socketAddress === undefined) {
		return undefined;
	}
	if (trusted.isEmpty || !trusted.isTrusted(socketAddress) || forwardedFor === undefined) {
		return normalizeAddress(socketAddress);
	}
	const hops: string[] = forwardedFor
		.split(",")
		.map((hop: string): string => hop.trim())
		.filter((hop: string): boolean => hop.length > 0);
	let client: string = normalizeAddress(socketAddress);
	// A reversed copy (ES2022 target: `toReversed` is ES2023) — the right-most hop is the one nearest the peer.
	for (const hop of [...hops].reverse()) {
		if (isIP(normalizeAddress(hop)) === 0) {
			return client;
		}
		client = normalizeAddress(hop);
		if (!trusted.isTrusted(hop)) {
			return client;
		}
	}
	return client;
}
