import { firstHeaderValue, type HeaderSource } from "./credentials";

/** The caller's IP and raw User-Agent as an audited security action records them. */
export interface RequestClientInfo {
	/** The server's trusted-proxy-aware client IP (Fastify's `request.ip`). */
	readonly ipAddress: string | null;
	/** The User-Agent header as sent, or `null`. */
	readonly userAgent: string | null;
}

/** The request facts {@link clientInfoOf} reads. */
export interface ClientInfoSource {
	readonly ip: string;
	readonly headers: HeaderSource["headers"];
}

/**
 * The caller's IP and User-Agent (its first value), for an audited security action (impersonation start and stop, a
 * sign-in).
 *
 * **How to use:** `clientInfoOf(request)`.
 * **Where to use:** audit records of security actions.
 * **Design:** Pure function (SRP).
 */
export function clientInfoOf(request: ClientInfoSource): RequestClientInfo {
	return { ipAddress: request.ip, userAgent: firstHeaderValue(request.headers["user-agent"]) ?? null };
}

/**
 * A short device label for an audit line: `Firefox on macOS`, or whichever of the two is known, or null.
 *
 * **How to use:** `deviceLabel(parsed.browserName, parsed.osName)`.
 * **Where to use:** request metadata on an actor.
 * **Design:** Pure function (SRP); parsing the User-Agent is the product's.
 */
export function deviceLabel(browser: string | null, os: string | null): string | null {
	if (browser !== null && os !== null) {
		return `${browser} on ${os}`;
	}
	return browser ?? os;
}
