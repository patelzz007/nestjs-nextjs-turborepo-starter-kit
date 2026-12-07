// ============================================
// health-probes.module.ts - the NestJS wiring of the health service
// ============================================
// `HealthProbesModule.forRoot` provides `HealthService`; the product says which modules its probes need (`imports`),
// how the database is pinged and which indicators are registered. The fixed provider is the module's static metadata;
// `forRoot` adds only the product-dependent ones (Nest merges both).
//
// Design: Builder (a dynamic module from options); DIP — the database probe and the indicators come in as factories;
// OCP — a product configures, never edits, the module.

import { Module, type DynamicModule, type FactoryProvider, type ModuleMetadata } from "@nestjs/common";

import { HEALTH_DATABASE_PROBE, HealthService, MODULE_HEALTH_INDICATORS } from "./health.service";
import type { ModuleHealthIndicator, RegisteredModuleHealthIndicator } from "./module-health";

/** How {@link HealthProbesModule.forRoot} is configured. */
export interface HealthProbesModuleOptions {
	/** Modules whose providers the two factories inject (e.g. the ORM module). */
	readonly imports: NonNullable<ModuleMetadata["imports"]>;
	/** Builds the database probe, typically `{ isHealthy: async () => { await orm.query("SELECT 1"); return true; } }`. */
	readonly database: Pick<FactoryProvider<ModuleHealthIndicator>, "useFactory" | "inject">;
	/** Builds the registered indicators and says which are critical. */
	readonly indicators: Pick<FactoryProvider<readonly RegisteredModuleHealthIndicator[]>, "useFactory" | "inject">;
}

/**
 * Provides and exports `HealthService`.
 *
 * **How to use:** `imports: [HealthProbesModule.forRoot({ imports: [OrmModule], database: { useFactory: (orm: Orm) =>
 * ({ isHealthy: async () => { await orm.ping(); return true; } }), inject: [Orm] }, indicators: { useFactory: (cache:
 * CacheIndicator) => [{ name: "cache", indicator: cache, critical: false }], inject: [CacheIndicator] } })]`, then
 * re-export it from the product's health module.
 * **Where to use:** the product's health module, once.
 * **Design:** Builder (static factory → `DynamicModule`); DIP — the product supplies the probes.
 */
@Module({ providers: [HealthService], exports: [HealthService] })
export class HealthProbesModule {
	/**
	 * The module with `options` bound.
	 *
	 * **How to use:** `HealthProbesModule.forRoot(options)` in an `imports` list.
	 * **Where to use:** the product's health module only.
	 * **Design:** Builder — only the product-dependent providers are added here.
	 */
	public static forRoot(options: HealthProbesModuleOptions): DynamicModule {
		return {
			module: HealthProbesModule,
			imports: options.imports,
			providers: [
				{ provide: HEALTH_DATABASE_PROBE, ...options.database },
				{ provide: MODULE_HEALTH_INDICATORS, ...options.indicators },
			],
		};
	}
}
