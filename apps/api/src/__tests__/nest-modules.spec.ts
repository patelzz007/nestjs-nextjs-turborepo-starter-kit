import "reflect-metadata";

import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import type { MiddlewareConsumer, Provider, Type } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { TestingModule } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { buildProviders, declaredProviders } from "../../e2e/support/module-providers";

const SRC_DIR: string = fileURLToPath(new URL("..", import.meta.url));

/** Every `*.module.ts` under src/, tests aside. */
function moduleFiles(directory: string): readonly string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry): readonly string[] => {
		const entryPath = join(directory, entry.name);
		if (entry.isDirectory()) {
			return entry.name === "__tests__" ? [] : moduleFiles(entryPath);
		}
		return entry.name.endsWith(".module.ts") ? [relative(SRC_DIR, entryPath)] : [];
	});
}

/** A module file's exports: classes (Nest modules among them) and other values. */
const ExportsSchema = z.record(
	z.string(),
	z.custom<object>(() => true),
);
const ClassSchema = z.custom<Type>((value) => value instanceof Function);

/** The Nest module metadata keys `@Module()` writes on its class. */
const MODULE_KEYS: readonly string[] = [MODULE_METADATA.IMPORTS, MODULE_METADATA.PROVIDERS, MODULE_METADATA.CONTROLLERS, MODULE_METADATA.EXPORTS];

function isNestModule(value: object): boolean {
	const type = ClassSchema.safeParse(value);
	// A dynamic module's class: `@Module({})` writes no metadata; its static `register()` builds the module.
	return type.success && (MODULE_KEYS.some((key: string): boolean => Reflect.hasOwnMetadata(key, type.data)) || Reflect.get(type.data, "register") instanceof Function);
}

/**
 * A module file may export a kit's module already bound to this app (`export const LogsModule: DynamicModule =
 * LoggingModule.forRoot(…)`): a `{ module, providers }` value whose class is itself a Nest module.
 */
const BoundDynamicModuleSchema = z.object({
	module: ClassSchema.refine(isNestModule),
	providers: z.array(z.custom<Provider>(() => true)).default([]),
});

/** The module classes a file exports, directly or as the class of a bound dynamic module, with the providers the binding adds. */
function exportedModules(exported: Readonly<Record<string, object>>): { readonly modules: readonly Type[]; readonly boundProviders: readonly Provider[] } {
	const modules: Type[] = [];
	const boundProviders: Provider[] = [];
	for (const value of Object.values(exported)) {
		const type = ClassSchema.safeParse(value);
		if (type.success && isNestModule(type.data)) {
			modules.push(type.data);
		}
		const bound = BoundDynamicModuleSchema.safeParse(value);
		if (bound.success) {
			modules.push(bound.data.module);
			boundProviders.push(...bound.data.providers);
		}
	}
	return { modules, boundProviders };
}

/**
 * The environment a module is built under, where the test default would refuse it: the transaction-log module is
 * only imported while the log is on (it is off under tests by default).
 */
const MODULE_ENVIRONMENT: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map([
	[join("platform", "infrastructure", "transaction-log", "transaction-log.module.ts"), { TRANSACTION_LOG_ENABLED: "true" }],
]);

/** What `consumer.apply(...)` hands back: the registration being configured. */
type MiddlewareConfigProxy = ReturnType<MiddlewareConsumer["apply"]>;
type Hook = (argument?: MiddlewareConsumer) => Promise<void> | void;
const HookSchema = z.custom<Hook>((value) => value instanceof Function);

/** A middleware consumer that accepts every registration (the module's `configure` is what runs). */
function acceptingConsumer(): MiddlewareConsumer {
	const proxy: MiddlewareConfigProxy = { exclude: (): MiddlewareConfigProxy => proxy, forRoutes: (): MiddlewareConsumer => consumer };
	const consumer: MiddlewareConsumer = { apply: (): MiddlewareConfigProxy => proxy };
	return consumer;
}

/** Runs a module class's own lifecycle hooks: `onModuleInit` (registrations) and `configure` (middleware). */
async function runModuleHooks(instance: object): Promise<void> {
	const onModuleInit = HookSchema.safeParse(Reflect.get(instance, "onModuleInit"));
	if (onModuleInit.success) {
		await Reflect.apply(onModuleInit.data, instance, []);
	}
	const configure = HookSchema.safeParse(Reflect.get(instance, "configure"));
	if (configure.success) {
		await Reflect.apply(configure.data, instance, [acceptingConsumer()]);
	}
}

describe("Nest modules", () => {
	const files = moduleFiles(SRC_DIR);

	it("finds the module files", () => {
		expect(files.length).toBeGreaterThan(0);
	});

	it.each(files)("%s declares at least one Nest module with its metadata", async (file: string) => {
		const exported = ExportsSchema.parse(await import(join(SRC_DIR, file)));

		expect(exportedModules(exported).modules.length).toBeGreaterThan(0);
	});

	it.each(files)("%s builds every provider it declares, and the module class runs its own hooks", async (file: string) => {
		const exported = ExportsSchema.parse(await import(join(SRC_DIR, file)));
		const { modules, boundProviders } = exportedModules(exported);
		const providers = [...modules.flatMap(declaredProviders), ...boundProviders];

		// Compiling instantiates every singleton provider (each class constructor and `useFactory` runs) and the module
		// classes themselves, whose collaborators are recording stand-ins.
		const { moduleRef } = await buildProviders([...providers, ...modules], MODULE_ENVIRONMENT.get(file));
		for (const type of modules) {
			await runModuleHooks(moduleRef.get(type));
		}
		await moduleRef.close();

		expect(moduleRef).toBeInstanceOf(TestingModule);
	});
});
