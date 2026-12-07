// ============================================
// maintenance-scheduler.module.ts — the one maintenance-scheduler registry of a NestJS service
// ============================================
// Design: Builder (a global dynamic module from the product's job preset); the registry is a fixed provider in the
// static metadata, `forRoot` adds only the product-dependent token.

import { Global, Module, type DynamicModule } from "@nestjs/common";
import type { JobsOptions } from "bullmq";

import { MAINTENANCE_JOB_OPTIONS, MaintenanceSchedulerRegistry } from "./maintenance-scheduler.registry";

/** How {@link MaintenanceSchedulerModule.forRoot} is configured. */
export interface MaintenanceSchedulerModuleOptions {
	/** BullMQ options of every maintenance tick: retries, and `removeOnComplete` / `removeOnFail` to bound Redis. */
	readonly jobOptions: JobsOptions;
}

/**
 * Provides the global {@link MaintenanceSchedulerRegistry} every queue module adds its schedulers to.
 *
 * **How to use:** `imports: [MaintenanceSchedulerModule.forRoot({ jobOptions: { attempts: 3, removeOnComplete: 50, removeOnFail: 200 } })]`
 * once in the root module; inject `MaintenanceSchedulerRegistry` anywhere.
 * **Where to use:** the root module, once.
 * **Design:** Builder (static factory → `DynamicModule`).
 */
@Global()
@Module({ providers: [MaintenanceSchedulerRegistry], exports: [MaintenanceSchedulerRegistry] })
export class MaintenanceSchedulerModule {
	/**
	 * The module with the product's job preset bound.
	 *
	 * **How to use:** `MaintenanceSchedulerModule.forRoot({ jobOptions })`.
	 * **Where to use:** the root module only (it is global).
	 * **Design:** Builder.
	 */
	public static forRoot(options: MaintenanceSchedulerModuleOptions): DynamicModule {
		return { module: MaintenanceSchedulerModule, global: true, providers: [{ provide: MAINTENANCE_JOB_OPTIONS, useValue: options.jobOptions }] };
	}
}
