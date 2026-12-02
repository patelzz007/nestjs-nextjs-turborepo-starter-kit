import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { Test } from "@nestjs/testing";
import type { CapabilitySlug, TenantApiKeyScope } from "@workspace/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHttpContext, testRequest } from "../../../../../../../e2e/support/http-execution-context";
import { handlerOf } from "../../../../../../../e2e/support/route-metadata";
import { API_KEY_VERIFICATION, type ApiKeyVerificationPort, type MerchantApiKeyAuthContext } from "../../../../../application/ports/api-key-verification.port";
import { RequestContextService } from "../../../../../infrastructure/context/request-context";
import { ALLOW_API_KEY_AUTH_KEY, API_KEY_AUTH_CONTEXT_KEY } from "../../api-keys/api-key-request";
import { AllowApiKeyAuth, DEFAULT_ALLOWED_API_KEY_SCOPES } from "../../decorators/allow-api-key-auth.decorator";
import { IS_PUBLIC_KEY } from "../../decorators/public.decorator";
import { ApiKeyAuthGuard } from "../api-key-auth.guard";

const mocks = vi.hoisted(() => ({ verify: vi.fn() }));

/** What each scope holds on the tenant API (the guard only reads the scope). */
const SCOPE_CAPABILITIES: Readonly<Record<TenantApiKeyScope, readonly CapabilitySlug[]>> = { POS: [], INTEGRATION: ["merchant:view_rewards"] };

function keyContext(scope: TenantApiKeyScope): MerchantApiKeyAuthContext {
	return {
		provider: "merchant",
		apiKeyId: "key-1",
		tenantId: "org-1",
		locationId: null,
		terminal: null,
		requireRegisteredTerminals: false,
		scope,
		capabilities: SCOPE_CAPABILITIES[scope],
	};
}

/** An `@AllowApiKeyAuth()` route (default options) called with a non-JWT API key. */
async function callTenantRoute(scope: TenantApiKeyScope): Promise<boolean> {
	mocks.verify.mockResolvedValue(keyContext(scope));
	const moduleRef = await Test.createTestingModule({
		providers: [ApiKeyAuthGuard, Reflector, RequestContextService, { provide: API_KEY_VERIFICATION, useValue: { verify: mocks.verify } }],
	}).compile();
	const request = testRequest({ headers: { "x-api-key": "mk_live_test" } });
	return moduleRef
		.get(ApiKeyAuthGuard)
		.canActivate(createHttpContext(request, { [ALLOW_API_KEY_AUTH_KEY]: { providers: ["merchant"], scopes: DEFAULT_ALLOWED_API_KEY_SCOPES } }));
}

/** Verification that answers one fixed context (or none) and records every key it was asked about. */
class FixedApiKeyVerification implements ApiKeyVerificationPort {
	public readonly asked: string[] = [];

	public constructor(private readonly answer: MerchantApiKeyAuthContext | null) {}

	public verify(plaintext: string): Promise<MerchantApiKeyAuthContext | null> {
		this.asked.push(plaintext);
		return Promise.resolve(this.answer);
	}
}

function guardWith(verification: FixedApiKeyVerification): ApiKeyAuthGuard {
	return new ApiKeyAuthGuard(new Reflector(), verification, new RequestContextService());
}

describe("ApiKeyAuthGuard routing", () => {
	it("lets a public route, and a route that takes no API key, through without looking for one", async () => {
		const verification = new FixedApiKeyVerification(keyContext("INTEGRATION"));
		const request = testRequest({ headers: { "x-api-key": "mk_live_test" } });

		await expect(guardWith(verification).canActivate(createHttpContext(request, { [IS_PUBLIC_KEY]: true }))).resolves.toBe(true);
		await expect(guardWith(verification).canActivate(createHttpContext(request))).resolves.toBe(true);
		expect(verification.asked).toEqual([]);
	});

	it("reads the route's options off its controller when the handler names none", async () => {
		@AllowApiKeyAuth()
		class KeyedController {
			public route(): void {}
		}
		const verification = new FixedApiKeyVerification(keyContext("INTEGRATION"));
		const context = new ExecutionContextHost(
			[testRequest({ headers: { "x-api-key": "mk_live_test" } }), {}, (): void => {}],
			KeyedController,
			handlerOf(KeyedController.prototype, "route"),
		);

		await expect(guardWith(verification).canActivate(context)).resolves.toBe(true);
		expect(verification.asked).toEqual(["mk_live_test"]);
	});

	it("leaves a request with no key, a JWT, or an already verified key to the next guard", async () => {
		const verification = new FixedApiKeyVerification(keyContext("INTEGRATION"));
		const keyed = { [ALLOW_API_KEY_AUTH_KEY]: {} };
		const verified = { ...testRequest({ headers: { "x-api-key": "mk_live_test" } }), [API_KEY_AUTH_CONTEXT_KEY]: keyContext("INTEGRATION") };

		await expect(guardWith(verification).canActivate(createHttpContext(testRequest(), keyed))).resolves.toBe(true);
		await expect(guardWith(verification).canActivate(createHttpContext(testRequest({ headers: { authorization: "Bearer aaa.bbb.ccc" } }), keyed))).resolves.toBe(true);
		await expect(guardWith(verification).canActivate(createHttpContext(verified, keyed))).resolves.toBe(true);
		expect(verification.asked).toEqual([]);
	});

	it("answers 401 API_KEY_INVALID for a key no provider recognises", async () => {
		const request = testRequest({ headers: { "x-api-key": "mk_live_unknown" } });

		await expect(guardWith(new FixedApiKeyVerification(null)).canActivate(createHttpContext(request, { [ALLOW_API_KEY_AUTH_KEY]: {} }))).rejects.toMatchObject({
			response: { error: "API_KEY_INVALID" },
		});
	});

	it("accepts a key in the default scopes on a route that names no scopes", async () => {
		const verification = new FixedApiKeyVerification(keyContext("INTEGRATION"));
		const request = testRequest({ headers: { "x-api-key": "mk_live_test" } });

		await expect(guardWith(verification).canActivate(createHttpContext(request, { [ALLOW_API_KEY_AUTH_KEY]: {} }))).resolves.toBe(true);
		expect(verification.asked).toEqual(["mk_live_test"]);
	});

	it("asks no provider the route does not name", async () => {
		const verification = new FixedApiKeyVerification(keyContext("INTEGRATION"));
		const request = testRequest({ headers: { "x-api-key": "mk_live_test" } });

		await expect(guardWith(verification).canActivate(createHttpContext(request, { [ALLOW_API_KEY_AUTH_KEY]: { providers: [] } }))).rejects.toBeInstanceOf(
			UnauthorizedException,
		);
		expect(verification.asked).toEqual([]);
	});
});

describe("ApiKeyAuthGuard key scope", () => {
	beforeEach(() => {
		mocks.verify.mockReset();
	});

	it("admits an integration key to the tenant API", async () => {
		await expect(callTenantRoute("INTEGRATION")).resolves.toBe(true);
		expect(mocks.verify).toHaveBeenCalledWith("mk_live_test");
	});

	it("binds the authenticated key as the request's principal (idempotency scope, audit trail)", async () => {
		const requestContext = new RequestContextService();
		const bound = await requestContext.run({ correlationId: "corr-key", ip: undefined, userAgent: undefined, edgeLocation: undefined }, async () => {
			await callTenantRoute("INTEGRATION");
			return requestContext.current()?.apiKey;
		});

		// The key's own store (`null` = tenant-wide) is the request's database store scope.
		expect(bound).toEqual({ apiKeyId: "key-1", tenantId: "org-1", terminalId: undefined, locationId: null });
	});

	it("refuses a paired till's POS key on the tenant API (403 API_KEY_SCOPE_FORBIDDEN)", async () => {
		await expect(callTenantRoute("POS")).rejects.toBeInstanceOf(ForbiddenException);
		await expect(callTenantRoute("POS")).rejects.toMatchObject({ response: { error: "API_KEY_SCOPE_FORBIDDEN" } });
	});
});
