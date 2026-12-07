import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";

import { describe, expect, it } from "vitest";

import { TrustedProxies } from "../client-ip";
import { RequestStartMiddleware, type RequestScopeRunner, type RequestStartSeed } from "../request-start";

const CLOUDFRONT_GEO: Record<string, string> = {
	"cloudfront-viewer-country": "MY",
	"cloudfront-viewer-city": "Kuala Lumpur",
	"cloudfront-viewer-time-zone": "Asia/Kuala_Lumpur",
};

/** A raw request from `remoteAddress` (none: a socket that never connected). */
function rawRequest(headers: Record<string, string>, remoteAddress?: string): IncomingMessage {
	const socket = new Socket();
	if (remoteAddress !== undefined) {
		Object.defineProperty(socket, "remoteAddress", { value: remoteAddress });
	}
	const raw = new IncomingMessage(socket);
	raw.headers = headers;
	return raw;
}

/** Records the seed it was opened with and runs the rest of the request. */
class RecordingScope implements RequestScopeRunner {
	public seed: RequestStartSeed | undefined;

	public run(seed: RequestStartSeed, next: () => void): void {
		this.seed = seed;
		next();
	}
}

/** Runs the middleware once; returns the seed, the echoed header and whether `next` ran. */
function start(trusted: readonly string[], raw: IncomingMessage): { seed: RequestStartSeed | undefined; echoed: string | number | string[] | undefined; ranNext: boolean } {
	const scope = new RecordingScope();
	const response = new ServerResponse(raw);
	let ranNext = false;
	new RequestStartMiddleware(scope, new TrustedProxies(trusted)).use(raw, response, (): void => {
		ranNext = true;
	});
	return { seed: scope.seed, echoed: response.getHeader("x-correlation-id"), ranNext };
}

describe("RequestStartMiddleware", () => {
	it("opens the scope with the incoming correlation id, the client IP and the User-Agent, echoes the id, and runs the request", () => {
		const { seed, echoed, ranNext } = start([], rawRequest({ "x-correlation-id": "corr-1", "user-agent": "probe-agent" }, "203.0.113.7"));

		expect(seed).toStrictEqual({ correlationId: "corr-1", ip: "203.0.113.7", userAgent: "probe-agent", edgeLocation: undefined });
		expect(echoed).toBe("corr-1");
		expect(ranNext).toBe(true);
	});

	it("resolves the client behind a trusted proxy and records the location that proxy forwarded", () => {
		const { seed } = start(["127.0.0.1"], rawRequest({ ...CLOUDFRONT_GEO, "x-forwarded-for": "198.51.100.4" }, "127.0.0.1"));

		expect(seed?.ip).toBe("198.51.100.4");
		expect(seed?.edgeLocation).toStrictEqual({ country: "MY", region: undefined, city: "Kuala Lumpur", timeZone: "Asia/Kuala_Lumpur" });
	});

	it("ignores geo headers a client sent directly, and from a socket with no peer address", () => {
		expect(start(["127.0.0.1"], rawRequest(CLOUDFRONT_GEO, "203.0.113.50")).seed?.edgeLocation).toBeUndefined();
		expect(start(["127.0.0.1"], rawRequest(CLOUDFRONT_GEO)).seed?.edgeLocation).toBeUndefined();
	});
});
