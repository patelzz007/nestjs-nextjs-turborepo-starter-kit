// ============================================
// request-info/user-agent-header.ts — the caller's User-Agent, bounded
// ============================================
// Design: pure readers; one bound for every place a User-Agent is kept.

import type { IncomingHttpHeaders, IncomingMessage } from "node:http";

import { readFirstHeader } from "@kit/core";

/** Longest User-Agent kept (request context, audit rows, sessions, invitations). */
export const MAX_USER_AGENT_LENGTH = 512;

/**
 * The `User-Agent` header, bounded to {@link MAX_USER_AGENT_LENGTH}.
 *
 * **How to use:** `readUserAgentHeader(headers)` when only the headers are at hand.
 * **Where to use:** request metadata readers.
 * **Design:** Pure function.
 */
export function readUserAgentHeader(headers: IncomingHttpHeaders): string | undefined {
	return readFirstHeader(headers["user-agent"])?.slice(0, MAX_USER_AGENT_LENGTH);
}

/**
 * The caller's User-Agent, bounded.
 *
 * **How to use:** `readUserAgent(request.raw)` (Fastify) or `readUserAgent(request)` (Node).
 * **Where to use:** middleware and audit.
 * **Design:** Adapter over {@link readUserAgentHeader}.
 */
export function readUserAgent(request: IncomingMessage): string | undefined {
	return readUserAgentHeader(request.headers);
}
