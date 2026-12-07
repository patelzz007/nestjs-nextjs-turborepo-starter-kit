// ============================================
// platform/infrastructure/http/throttle-trackers.ts — the rate-limit tracker keys of the API's requests (ADR 071)
// ============================================
// The client IP comes from `@kit/http/request-info` (Fastify's `request.ip`, computed with the same trusted-proxy
// list); the principal shapes (`user.id` / `user.sub` from the access token, `apiKeyAuth.apiKeyId` from the key guard)
// are this API's request augmentation, so the trackers stay here.
//
// Design: pure functions over a request read through zod schemas (no casts, no `typeof`).

import { normalizeAddress } from "@kit/http/request-info";
import { z } from "zod";

/** Fallback tracker key when a request carries no IP at all. */
export const UNKNOWN_CLIENT_TRACKER = "unknown";

const IpTrackerSchema = z.object({ ip: z.string().min(1) });
const UserIdTrackerSchema = z.object({ user: z.object({ id: z.string().min(1) }) });
const UserSubTrackerSchema = z.object({ user: z.object({ sub: z.string().min(1) }) });
const ApiKeyTrackerSchema = z.object({ apiKeyAuth: z.object({ apiKeyId: z.string().min(1) }) });

/**
 * Client-IP rate-limit tracker key: Fastify's `request.ip` (normalised). No forwarding header is read here. A request
 * without an IP is `unknown`, so those clients share one bucket. Credential and webhook throttlers always use this key:
 * credential stuffing is limited per source, never per target account (migration plan §10.2).
 *
 * **How to use:** as a throttler's tracker, or wherever a per-source key is needed.
 * **Where to use:** throttler options, the exemption list.
 * **Design:** Pure function.
 */
export function clientIpThrottleTracker(request: object): string {
	const byIp = IpTrackerSchema.safeParse(request);
	return byIp.success ? normalizeAddress(byIp.data.ip) : UNKNOWN_CLIENT_TRACKER;
}

/**
 * Whether the request carries a verified user or API key (rate-limit headers go only to these, ADR 071).
 *
 * **How to use:** `hasAuthenticatedPrincipal(request)`.
 * **Where to use:** the throttler guards' ports.
 * **Design:** Pure predicate.
 */
export function hasAuthenticatedPrincipal(request: object): boolean {
	return UserIdTrackerSchema.safeParse(request).success || UserSubTrackerSchema.safeParse(request).success || ApiKeyTrackerSchema.safeParse(request).success;
}

/**
 * Principal rate-limit tracker key: an authenticated user is `user:<id>` (access-token `id`, otherwise `sub`); an API
 * key is `key:<apiKeyId>`; otherwise the client IP ({@link clientIpThrottleTracker}).
 *
 * **How to use:** as the `default` throttler's tracker.
 * **Where to use:** throttler options.
 * **Design:** Chain of responsibility — the first principal shape that matches wins.
 */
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
