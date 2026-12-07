import { Injectable, type CanActivate } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { InjectThrottlerOptions, InjectThrottlerStorage, type ThrottlerModuleOptions, type ThrottlerStorage } from "@nestjs/throttler";

import type { RateLimitRefusal, RateLimitSubjectKind } from "@kit/rate-limit";
import { PolicyThrottlerGuard, type PolicyThrottlerPorts } from "@kit/rate-limit/nest";

import { hasAuthenticatedPrincipal } from "../../../../infrastructure/http/throttle-trackers";
import { RateLimitExemptions } from "../../../../infrastructure/rate-limiting/rate-limit-exemptions";
import { RateLimitRefusalLog } from "../../../../infrastructure/rate-limiting/rate-limit-refusal-log";
import { API_THROTTLERS } from "../../../../infrastructure/throttling/api-throttlers";
import { PRE_AUTH_THROTTLER } from "./rate-limit-policy";

/**
 * The API's answers to the kit guard's questions (ADR 071): exempt traffic (a live load-test key,
 * `RATE_LIMIT_EXEMPT_CIDRS`) is counted but never refused; refusals go to the capped, masked refusal stream; only an
 * authenticated user or API key receives the `RateLimit` headers; throttlers report under their policy names.
 *
 * **How to use:** `apiThrottlerPorts(exemptions, refusals)` in each guard's constructor.
 * **Where to use:** the two scoped guards below.
 * **Design:** Adapter — the API's exemption list, refusal log and request augmentation, shaped as the kit's
 * `PolicyThrottlerPorts` (DIP).
 */
function apiThrottlerPorts(exemptions: RateLimitExemptions, refusals: RateLimitRefusalLog): PolicyThrottlerPorts {
	return {
		exemptionFor: (request: object): Promise<string | null> => exemptions.reasonFor(request),
		recordRefusal: (refusal: RateLimitRefusal): Promise<void> => refusals.record(refusal),
		isAuthenticated: (request: object): boolean => hasAuthenticatedPrincipal(request),
		policyNameOf: (throttlerName: string): string => API_THROTTLERS.policyNameOf(throttlerName),
		isSecurityThrottler: (throttlerName: string): boolean => API_THROTTLERS.isSecurity(throttlerName),
		subjectKindOf: (throttlerName: string): RateLimitSubjectKind => API_THROTTLERS.subjectKindOf(throttlerName),
	};
}

/**
 * The coarse pre-authentication throttler only (`preAuth`, per client IP). Registered BEFORE `AuthGuard` in
 * `APP_GUARD_ORDER`, so requests with bad or missing credentials are counted before authentication rejects them.
 *
 * **How to use:** listed in `APP_GUARD_ORDER`; Nest injects its five collaborators.
 * **Where to use:** the API's guard order only.
 * **Design:** Inheritance — `@kit/rate-limit`'s `PolicyThrottlerGuard` with the `preAuth` subset (Template-method
 * hook `keeps`); restates `implements CanActivate` so the Nest lint plugin recognises the guard.
 */
@Injectable()
export class PreAuthThrottlerGuard extends PolicyThrottlerGuard implements CanActivate {
	/**
	 * Wires the kit guard to Nest's throttler options and storage and the API's ports.
	 *
	 * **How to use:** Nest injects it; tests pass their own collaborators.
	 * **Where to use:** the throttling module and guard tests.
	 * **Design:** Adapter — Nest's DI on one side, the kit's constructor on the other.
	 */
	public constructor(
		@InjectThrottlerOptions() options: ThrottlerModuleOptions,
		@InjectThrottlerStorage() storage: ThrottlerStorage,
		reflector: Reflector,
		exemptions: RateLimitExemptions,
		refusals: RateLimitRefusalLog,
	) {
		super(options, storage, reflector, apiThrottlerPorts(exemptions, refusals));
	}

	/**
	 * Runs only the `preAuth` throttler.
	 *
	 * **How to use:** called by the kit guard's `onModuleInit`.
	 * **Where to use:** inside the guard only.
	 * **Design:** Template-method hook.
	 */
	protected keeps(throttlerName: string): boolean {
		return throttlerName === PRE_AUTH_THROTTLER;
	}
}

/**
 * Every named throttler except `preAuth` (`strict`, `default`, `webhook`). Registered AFTER `AuthGuard`, so the
 * principal tracker sees `request.user`.
 *
 * **How to use:** listed in `APP_GUARD_ORDER`; Nest injects its five collaborators.
 * **Where to use:** the API's guard order only.
 * **Design:** Inheritance — `@kit/rate-limit`'s `PolicyThrottlerGuard` with every throttler but `preAuth`; restates
 * `implements CanActivate` so the Nest lint plugin recognises the guard.
 */
@Injectable()
export class PrincipalThrottlerGuard extends PolicyThrottlerGuard implements CanActivate {
	/**
	 * Wires the kit guard to Nest's throttler options and storage and the API's ports.
	 *
	 * **How to use:** Nest injects it; tests pass their own collaborators.
	 * **Where to use:** the throttling module and guard tests.
	 * **Design:** Adapter — Nest's DI on one side, the kit's constructor on the other.
	 */
	public constructor(
		@InjectThrottlerOptions() options: ThrottlerModuleOptions,
		@InjectThrottlerStorage() storage: ThrottlerStorage,
		reflector: Reflector,
		exemptions: RateLimitExemptions,
		refusals: RateLimitRefusalLog,
	) {
		super(options, storage, reflector, apiThrottlerPorts(exemptions, refusals));
	}

	/**
	 * Runs every throttler but `preAuth`.
	 *
	 * **How to use:** called by the kit guard's `onModuleInit`.
	 * **Where to use:** inside the guard only.
	 * **Design:** Template-method hook.
	 */
	protected keeps(throttlerName: string): boolean {
		return throttlerName !== PRE_AUTH_THROTTLER;
	}
}
