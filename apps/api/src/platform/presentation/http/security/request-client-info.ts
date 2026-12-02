import type { FastifyRequest } from "fastify";

/** The caller's IP and raw User-Agent as an audited security action records them (impersonation start and stop). */
export interface RequestClientInfo {
	/** Fastify's trusted-proxy-aware `request.ip` (the same IP `extractClientInfo` reads). */
	readonly ipAddress: string | null;
	/** The User-Agent header as sent, or `null`. */
	readonly userAgent: string | null;
}

export function clientInfoOf(request: Pick<FastifyRequest, "headers" | "ip">): RequestClientInfo {
	return { ipAddress: request.ip, userAgent: request.headers["user-agent"] ?? null };
}
