import type { FastifyRequest } from "fastify";

import { readUserAgentHeader } from "@kit/http/request-info";

/** The calling device and client IP, as stored on sessions, impersonation logs and invitations. */
export interface ClientInfo {
	readonly deviceInfo: string | undefined;
	/** Fastify's `request.ip`: always set (the socket address when no trusted proxy forwarded one). */
	readonly ipAddress: string;
}

/**
 * Device (User-Agent, bounded) and client IP of a request. The IP is Fastify's
 * `request.ip`, computed with the SAME trusted-proxy list and semantics as the
 * request context (`TRUST_PROXY`, `@kit/http/request-info`'s `resolveClientIp`): a forwarding
 * header from an untrusted peer is never believed.
 */
export function extractClientInfo(req: Pick<FastifyRequest, "headers" | "ip">): ClientInfo {
	return { deviceInfo: readUserAgentHeader(req.headers), ipAddress: req.ip };
}
