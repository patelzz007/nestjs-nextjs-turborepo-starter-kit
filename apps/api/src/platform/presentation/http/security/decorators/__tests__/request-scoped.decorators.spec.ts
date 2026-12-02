import { UnauthorizedException } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createHttpContext, testRequest } from "../../../../../../../e2e/support/http-execution-context";
import { resolveParameter } from "../../../../../../../e2e/support/param-decorator";
import { handlerOf } from "../../../../../../../e2e/support/route-metadata";
import type { TillPoint as TillPointValue } from "../../../../../application/ports/till-resolution.port";
import { TILL_POINT_KEY, TillPointMissingError } from "../../api-keys/api-key-request";
import { MERCHANT_ACTOR_KEY, type MerchantActor } from "../../api-keys/merchant-actor";
import { ALLOW_RESTRICTED_SESSION_KEY, REQUIRES_FULL_SESSION_KEY, RestrictedSessionGuard } from "../../guards/restricted-session.guard";
import { GetMerchantActor } from "../get-merchant-actor.decorator";
import { AllowRestrictedSession, RequiresFullSession } from "../requires-full-session.decorator";
import { TillPoint } from "../till-point.decorator";

const MEMBER: MerchantActor = { kind: "user", userId: "user-1", tenantId: "org-1", tenantSlug: "brew-and-bean" };
const TILL: TillPointValue = { tenantId: "org-1", locationId: "store-1", terminalId: "TERM-AAAA2222", apiKeyId: "key-1" };

const MerchantActorSchema = z.custom<MerchantActor>((value) => value instanceof Object);
const TillPointSchema = z.custom<TillPointValue>((value) => value instanceof Object);

describe("GetMerchantActor", () => {
	it("hands the route the merchant actor the interceptor resolved", () => {
		const request = { ...testRequest(), [MERCHANT_ACTOR_KEY]: MEMBER };

		expect(resolveParameter(GetMerchantActor(), createHttpContext(request), MerchantActorSchema)).toBe(MEMBER);
	});

	it("answers 401 MERCHANT_AUTH_REQUIRED when no merchant actor was resolved", () => {
		expect(() => resolveParameter(GetMerchantActor(), createHttpContext(testRequest()), MerchantActorSchema)).toThrow(UnauthorizedException);
	});
});

describe("TillPoint", () => {
	it("hands the route the till the POS guard resolved", () => {
		const request = { ...testRequest(), [TILL_POINT_KEY]: TILL };

		expect(resolveParameter(TillPoint(), createHttpContext(request), TillPointSchema)).toBe(TILL);
	});

	it("fails loudly on a route that reads the till without the POS guard", () => {
		expect(() => resolveParameter(TillPoint(), createHttpContext(testRequest()), TillPointSchema)).toThrow(TillPointMissingError);
	});
});

describe("session scope decorators", () => {
	class Routes {
		@RequiresFullSession()
		public full(): void {}

		@AllowRestrictedSession()
		public enrollment(): void {}
	}
	const reflector = new Reflector();

	it("marks a full-session route and guards it with the restricted-session guard", () => {
		expect(reflector.get(REQUIRES_FULL_SESSION_KEY, handlerOf(Routes.prototype, "full"))).toBe(true);
		expect(reflector.get(GUARDS_METADATA, handlerOf(Routes.prototype, "full"))).toEqual([RestrictedSessionGuard]);
	});

	it("lets a restricted enrollment session through a route that allows it", () => {
		expect(reflector.get(ALLOW_RESTRICTED_SESSION_KEY, handlerOf(Routes.prototype, "enrollment"))).toBe(true);
	});
});
