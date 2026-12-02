// ============================================
// platform/infrastructure/http/client-ip.ts — THE client-IP resolution (ADR 017)
// ============================================
// One rule, used by the request context (audit rows, session devices,
// impersonation logs), Fastify's `request.ip` (same trusted-proxy list) and
// every rate-limit tracker:
//
//   - No trusted proxies configured (`TRUST_PROXY` unset — the default):
//     the client IP is the TCP peer. Forwarding headers are ignored entirely,
//     because any client can send them.
//   - Trusted proxies configured: walk from the TCP peer back through
//     `X-Forwarded-For` (right to left) and take the first address that is
//     NOT a trusted proxy. A client can prepend whatever it likes to
//     `X-Forwarded-For`; it can never make an untrusted hop look trusted.
//     These are the semantics of Fastify's `trustProxy` (proxy-addr).
//
// `cf-connecting-ip` / `x-real-ip` are deliberately NOT read: cloudflared and
// reverse proxies also set `X-Forwarded-For`, which is resolved above with the
// trust boundary enforced.

import { BlockList, isIP } from "node:net";

import { z } from "zod";

/** Named address ranges accepted in `TRUST_PROXY` (the names proxy-addr / Fastify use). */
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

/** True for one `TRUST_PROXY` entry: a preset name, an IP address, or `address/prefix`. */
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

/** Values of `TRUST_PROXY` that mean "trust no proxy". */
const TRUST_NO_PROXY_VALUES: ReadonlySet<string> = new Set<string>(["", "0", "false", "off"]);
/** Values that used to mean "trust every peer" — refused: that makes `X-Forwarded-For` spoofable. */
const TRUST_ANY_PROXY_VALUES: ReadonlySet<string> = new Set<string>(["1", "true", "on", "*"]);

/**
 * `TRUST_PROXY`: unset/`0`/`false`/`off` → trust no proxy (the client IP is
 * the TCP peer); otherwise a comma-separated list of the proxies that sit in
 * front of the API — IPs, CIDRs (`10.0.0.0/8`) or `loopback` / `linklocal` /
 * `uniquelocal`. "Trust everything" (`1`/`true`) is rejected.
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

/** Normalize a socket / header address for matching (`::ffff:a.b.c.d` → `a.b.c.d`). */
export function normalizeAddress(address: string): string {
	const trimmed: string = address.trim();
	const unmapped: string = trimmed.toLowerCase().startsWith(IPV4_MAPPED_PREFIX) ? trimmed.slice(IPV4_MAPPED_PREFIX.length) : trimmed;
	return isIP(unmapped) === IPV4_FAMILY ? unmapped : trimmed;
}

/** The `BlockList` family of a validated address. */
function addressType(address: string): "ipv4" | "ipv6" {
	return isIP(address) === IPV4_FAMILY ? "ipv4" : "ipv6";
}

/** The configured set of trusted proxies, compiled once. */
export class TrustedProxies {
	private readonly blockList: BlockList = new BlockList();
	public readonly isEmpty: boolean;

	public constructor(public readonly entries: readonly string[]) {
		this.isEmpty = entries.length === 0;
		for (const entry of entries) {
			const preset = TrustedProxyPresetSchema.safeParse(entry);
			for (const range of preset.success ? TRUSTED_PROXY_PRESETS[preset.data] : [entry]) {
				this.add(range);
			}
		}
	}

	/** True when `address` belongs to a trusted proxy. */
	public isTrusted(address: string): boolean {
		const normalized: string = normalizeAddress(address);
		const family: number = isIP(normalized);
		if (family === 0) {
			return false;
		}
		return this.blockList.check(normalized, addressType(normalized));
	}

	/** The value for Fastify's `trustProxy` option — identical semantics. */
	public toFastifyTrustProxy(): false | string[] {
		return this.isEmpty ? false : [...this.entries];
	}

	/** Adds one validated range (see {@link TrustProxyEnvSchema}) or preset range: an address, or `address/prefix`. */
	private add(range: string): void {
		const slash: number = range.indexOf("/");
		if (slash === -1) {
			this.blockList.addAddress(range, addressType(range));
			return;
		}
		const address: string = range.slice(0, slash);
		this.blockList.addSubnet(address, Number(range.slice(slash + 1)), addressType(address));
	}
}

/**
 * The client IP of one request: the TCP peer, or — through trusted proxies
 * only — the first untrusted address walking `X-Forwarded-For` right to left.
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
	for (const hop of hops.toReversed()) {
		if (isIP(normalizeAddress(hop)) === 0) {
			// A malformed hop ends the trusted chain: report the last proxy that handed it over.
			return client;
		}
		client = normalizeAddress(hop);
		if (!trusted.isTrusted(hop)) {
			return client;
		}
	}
	return client;
}

/** Fallback tracker key when a request carries no IP at all. */
export const UNKNOWN_CLIENT_TRACKER = "unknown";

const IpTrackerSchema = z.object({ ip: z.string().min(1) });
const UserIdTrackerSchema = z.object({ user: z.object({ id: z.string().min(1) }) });
const UserSubTrackerSchema = z.object({ user: z.object({ sub: z.string().min(1) }) });
const ApiKeyTrackerSchema = z.object({ apiKeyAuth: z.object({ apiKeyId: z.string().min(1) }) });

/**
 * Client-IP rate-limit tracker key: Fastify's `request.ip`, which Fastify
 * computes with the trusted-proxy list above (`trustProxy` in bootstrap-app.ts).
 * No forwarding header is read here. A request without an IP is `unknown`, so
 * those clients share one bucket.
 *
 * Credential and webhook throttlers always use this key: credential stuffing is
 * limited per source, never per target account (migration plan §10.2).
 */
export function clientIpThrottleTracker(request: object): string {
	const byIp = IpTrackerSchema.safeParse(request);
	return byIp.success ? normalizeAddress(byIp.data.ip) : UNKNOWN_CLIENT_TRACKER;
}

/**
 * Principal rate-limit tracker key.
 *
 * An authenticated user is `user:<id>` (access-token `id`, otherwise `sub`).
 * An API key is `key:<apiKeyId>` from the key guard's `apiKeyAuth` bag.
 * Otherwise the client IP (`clientIpThrottleTracker`).
 */
/** Whether the request carries a verified user or API key (rate-limit headers go only to these, ADR 071). */
export function hasAuthenticatedPrincipal(request: object): boolean {
	return UserIdTrackerSchema.safeParse(request).success || UserSubTrackerSchema.safeParse(request).success || ApiKeyTrackerSchema.safeParse(request).success;
}

export function principalThrottleTracker(request: object): string {
	const byUserId = UserIdTrackerSchema.safeParse(request);
	if (byUserId.success) {
		return `user:${byUserId.data.user.id}`;
	}
	const byUserSub = UserSubTrackerSchema.safeParse(request);
	if (byUserSub.success) {
		return `user:${byUserSub.data.user.sub}`;
	}
	const byApiKey = ApiKeyTrackerSchema.safeParse(request);
	if (byApiKey.success) {
		return `key:${byApiKey.data.apiKeyAuth.apiKeyId}`;
	}
	return clientIpThrottleTracker(request);
}
