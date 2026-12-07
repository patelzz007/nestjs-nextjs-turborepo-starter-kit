import { RateLimiterThrottlerStorage, ThrottlerStorageModule } from "@kit/rate-limit/nest";
import { type DynamicModule, Inject, Module, type OnModuleInit } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";

import { ConfigModule } from "../../../../../config/config.module";
import { TypedConfigService } from "../../../../../config/typed-config.service";
import { describeSlidingWindow, describeWindow, RateLimitPolicyRegistry } from "../../../../application/rate-limiting/rate-limit-policy-registry";
import { API_THROTTLERS } from "../../../../infrastructure/throttling/api-throttlers";
import { PreAuthThrottlerGuard, PrincipalThrottlerGuard } from "./scoped-throttler.guards";
import { PRE_AUTH_LIMIT_MULTIPLIER, PRE_AUTH_THROTTLER, RATE_LIMIT_POLICY, type RateLimitPolicy } from "./rate-limit-policy";
import { throttlerOptionsFactory } from "./throttler-options.factory";

/**
 * The one throttler storage (`@kit/rate-limit/nest`), bound to the API's throttler table so the storage and the
 * guards read the same policy names. Design: Dependency Inversion — the kit owns the storage, the app supplies the table.
 */
const throttlerStorage: DynamicModule = ThrottlerStorageModule.forPolicies(API_THROTTLERS);

/**
 * The only `ThrottlerModule` registration in the app (named `strict`, `default`
 * and `webhook` throttlers). `ThrottlerModule` is global, so a second
 * registration anywhere would compete for `THROTTLER_OPTIONS` and the global
 * `ThrottlerGuard` could pick up the wrong one (review finding 1).
 */
const throttlerRegistration: DynamicModule = ThrottlerModule.forRootAsync({
	imports: [ConfigModule, throttlerStorage],
	inject: [TypedConfigService, RateLimiterThrottlerStorage],
	useFactory: throttlerOptionsFactory,
});

/** Imported once from `AppModule`. The two scoped guards run as `APP_GUARD`s (`APP_GUARD_ORDER`). */
@Module({
	imports: [throttlerRegistration, throttlerStorage],
	providers: [PreAuthThrottlerGuard, PrincipalThrottlerGuard],
	exports: [throttlerRegistration, throttlerStorage, PreAuthThrottlerGuard, PrincipalThrottlerGuard],
})
export class ThrottlingModule implements OnModuleInit {
	public constructor(
		@Inject(RateLimitPolicyRegistry) private readonly registry: Pick<RateLimitPolicyRegistry, "register">,
		@Inject(TypedConfigService) private readonly config: Pick<TypedConfigService, "rateLimits">,
	) {}

	/** The route throttlers, as the admin Rate limits page lists them (ADR 071). */
	public onModuleInit(): void {
		const { throttleDefaultLimit, throttleTtlMs } = this.config.rateLimits;
		const policies: readonly RateLimitPolicy[] = Object.values(RATE_LIMIT_POLICY);
		const strictLimits = policies.filter((policy: RateLimitPolicy): boolean => policy.throttler === "strict").map((policy: RateLimitPolicy): number => policy.limit);
		const webhook = RATE_LIMIT_POLICY.webhook;
		this.registry.register(
			{
				name: API_THROTTLERS.policyNameOf(PRE_AUTH_THROTTLER),
				algorithm: "sliding-window",
				subject: "ip",
				limit: describeSlidingWindow(throttleDefaultLimit * PRE_AUTH_LIMIT_MULTIPLIER, throttleTtlMs),
				failMode: "closed",
				penalty: true,
			},
			{
				name: API_THROTTLERS.policyNameOf("strict"),
				algorithm: "sliding-window",
				subject: "ip",
				limit: `${String(Math.min(...strictLimits))}–${String(Math.max(...strictLimits))} per ${describeWindow(throttleTtlMs)}, by route`,
				failMode: "closed",
				penalty: true,
			},
			{
				name: API_THROTTLERS.policyNameOf("default"),
				algorithm: "sliding-window",
				subject: "principal",
				limit: describeSlidingWindow(throttleDefaultLimit, throttleTtlMs),
				failMode: "open",
				penalty: false,
			},
			{
				name: API_THROTTLERS.policyNameOf("webhook"),
				algorithm: "sliding-window",
				subject: "ip",
				limit: describeSlidingWindow(webhook.limit, webhook.ttlMs),
				failMode: "open",
				penalty: false,
			},
		);
	}
}
