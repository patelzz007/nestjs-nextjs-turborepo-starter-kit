// Builds the providers one Nest module declares, with every collaborator it does not declare replaced by a recording
// stand-in (see CollaboratorRecorder): a unit spec reaches a module's `useFactory` wiring (a scope factory, a port
// bound to a token) without the module's imports, a database or a broker.

import type { Provider, Type } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { Test, type TestingModule } from "@nestjs/testing";
import { z } from "zod";

import { CLOCK } from "../../src/platform/application/clock.port";
import { SystemClock } from "../../src/platform/infrastructure/system-clock";
import { TypedConfigService } from "../../src/config/typed-config.service";
import { CollaboratorRecorder } from "./controller-harness";
import { createTestTypedConfig } from "./test-api-env";

const ProviderListSchema = z.array(z.custom<Provider>(() => true));

/** The providers a static module's `@Module()` declares (none for a class without that metadata). */
export function declaredProviders(type: Type): readonly Provider[] {
	return ProviderListSchema.parse(Reflect.getOwnMetadata(MODULE_METADATA.PROVIDERS, type) ?? []);
}

/** A module's providers, compiled (every singleton constructed), with the recorder that answered their collaborators. */
export interface BuiltModuleProviders {
	readonly moduleRef: TestingModule;
	readonly recorder: CollaboratorRecorder;
}

/**
 * Compiles `providers` with the test configuration (under `environment`) and the system clock as the real
 * collaborators, and a {@link CollaboratorRecorder} stand-in for every other one.
 */
export async function buildProviders(providers: readonly Provider[], environment: Readonly<Record<string, string>> = {}): Promise<BuiltModuleProviders> {
	const recorder = new CollaboratorRecorder();
	const moduleRef = await Test.createTestingModule({
		providers: [...providers, { provide: TypedConfigService, useValue: createTestTypedConfig(environment) }, { provide: CLOCK, useValue: new SystemClock() }],
	})
		.useMocker((): object => recorder.collaborator())
		.compile();
	return { moduleRef, recorder };
}
