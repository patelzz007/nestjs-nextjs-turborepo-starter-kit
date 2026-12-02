// ============================================
// e2e/support/test-api-env.ts - TEST-ONLY environment fixtures
// ============================================
// The fake environment values (./test-api-env-values, re-exported here) and
// the validated configurations built from them. NEVER copy one of these into
// a real .env file.

import { parseApiConfig } from "../../src/config/api-config";
import type { ApiConfig } from "../../src/config/api-config.schema";
import { TypedConfigService } from "../../src/config/typed-config.service";
import { TEST_API_ENV } from "./test-api-env-values";

export * from "./test-api-env-values";

/** A fully validated `ApiConfig` built from the fixture (through the real schema) plus `overrides`. An `undefined` override removes that variable. */
export function createTestApiConfig(overrides: Readonly<Record<string, string | undefined>> = {}): ApiConfig {
	return parseApiConfig({ ...TEST_API_ENV, ...overrides });
}

/** `TypedConfigService` over {@link createTestApiConfig}. */
export function createTestTypedConfig(overrides: Readonly<Record<string, string | undefined>> = {}): TypedConfigService {
	return new TypedConfigService(createTestApiConfig(overrides));
}
