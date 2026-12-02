import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";

import { accessToken } from "../../../../../../e2e/support/http-execution-context";
import { captureFastifyRequest } from "../../../../../../e2e/support/fastify-request";
import type { RequestMetadata } from "../../../../application/actor-context";
import { UNMATCHED_ENDPOINT } from "../../../../infrastructure/audit/http-audit-entry";
import { RequestContextService, type RequestContext } from "../../../../infrastructure/context/request-context";
import { actorForPrincipal, buildRequestMetadata, resolveRequestPrincipal } from "../request-principal";

const METADATA: RequestMetadata = { requestId: "corr-1", ip: null, userAgent: null, deviceLabel: null, endpoint: "/api/v1/test" };

/** The request context of a request sent with `userAgent`. */
function contextWith(userAgent: string | undefined): RequestContext {
	const service = new RequestContextService();
	return service.run({ correlationId: "corr-1", ip: "203.0.113.7", userAgent, edgeLocation: undefined }, () => {
		const current = service.current();
		if (current === undefined) {
			throw new Error("no request context");
		}
		return current;
	});
}

/** A real request Fastify routed, as matched to `url` (`undefined`: no route matched). */
async function routed(url: string | undefined): Promise<Pick<FastifyRequest, "routeOptions">> {
	const { routeOptions } = await captureFastifyRequest({ headers: {} });
	return { routeOptions: { ...routeOptions, url } };
}

describe("actorForPrincipal", () => {
	it("records no impersonator for an impersonation token that names none", () => {
		const decision = resolveRequestPrincipal({ user: accessToken({ isImpersonating: true, originalUserId: undefined }), apiKey: undefined, requestTenantId: undefined });

		expect(actorForPrincipal(decision, METADATA)).toMatchObject({ status: "resolved", actor: { kind: "user", impersonatorUserId: null } });
	});
});

describe("buildRequestMetadata", () => {
	it("names the route template, and an unmatched request as such", async () => {
		expect(buildRequestMetadata(await routed("/api/v1/rewards/:rewardId"), contextWith(undefined)).endpoint).toBe("/api/v1/rewards/:rewardId");
		expect(buildRequestMetadata(await routed(undefined), contextWith(undefined)).endpoint).toBe(UNMATCHED_ENDPOINT);
	});

	it("labels the device by browser and system, by whichever one the agent names, or not at all", async () => {
		const request = await routed("/api/v1/test");
		const label = (userAgent: string | undefined): string | null => buildRequestMetadata(request, contextWith(userAgent)).deviceLabel;

		expect(label("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")).toBe("Chrome on Windows");
		expect(label("Mozilla/5.0 (X11; Linux x86_64)")).toBe("Linux");
		expect(label("Opera/9.80 Presto/2.12.388 Version/12.16")).toBe("Opera");
		expect(label("internal-health-probe")).toBeNull();
		expect(label(undefined)).toBeNull();
	});
});
