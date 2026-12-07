// ============================================
// nest/throttler-storage.module.ts - one RateLimiterThrottlerStorage for the product's throttlers
// ============================================
// Design: Builder (a dynamic module bound to the product's table); the storage is one singleton, built by a factory
// from `RATE_LIMITER` (the product's global rate-limiting module) and `THROTTLER_POLICIES`, so the framework's guard
// and every custom guard share it.

import { Module, type DynamicModule, type Provider } from "@nestjs/common";

import { RATE_LIMITER, type RateLimiter } from "../rate-limiter.port";
import { RateLimiterThrottlerStorage } from "./rate-limiter-throttler.storage";
import { THROTTLER_POLICIES, type ThrottlerPolicies } from "./throttler-policies";

/**
 * The storage over the injected limiter and policies.
 *
 * **Design:** Factory — the one place the storage is constructed for Nest (the class itself carries no decorators).
 */
function throttlerStorage(limiter: RateLimiter, policies: ThrottlerPolicies): RateLimiterThrottlerStorage {
	return new RateLimiterThrottlerStorage(limiter, policies);
}

/** The storage's provider: built from the limiter and the policies. */
const THROTTLER_STORAGE_PROVIDER: Provider = { provide: RateLimiterThrottlerStorage, useFactory: throttlerStorage, inject: [RATE_LIMITER, THROTTLER_POLICIES] };

/**
 * Provides the one {@link RateLimiterThrottlerStorage} and the product's {@link ThrottlerPolicies}.
 *
 * **How to use:** `imports: [ThrottlerStorageModule.forPolicies(THROTTLERS)]`, then inject
 * `RateLimiterThrottlerStorage` into the `ThrottlerModule` options factory.
 * **Where to use:** the product's throttling module.
 * **Design:** Builder; the table is a value (`useValue`), the storage a singleton built by a factory.
 */
@Module({})
export class ThrottlerStorageModule {
	/**
	 * The module bound to `policies`.
	 *
	 * **How to use:** `ThrottlerStorageModule.forPolicies(THROTTLERS)`.
	 * **Where to use:** wherever the storage or the policies are injected.
	 * **Design:** Builder — the product's table is the one variable.
	 */
	public static forPolicies(policies: ThrottlerPolicies): DynamicModule {
		return {
			module: ThrottlerStorageModule,
			providers: [{ provide: THROTTLER_POLICIES, useValue: policies }, THROTTLER_STORAGE_PROVIDER],
			exports: [THROTTLER_POLICIES, RateLimiterThrottlerStorage],
		};
	}
}
