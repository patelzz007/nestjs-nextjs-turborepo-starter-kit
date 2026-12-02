// ── Unit-test env bootstrap (hermetic) ────────────────────────────────────
// Unit tests never read apps/api/.env: the whole environment the API schema
// needs comes from the TEST-ONLY fixture (e2e/support/test-api-env.ts), so a
// developer's local secrets or broker URLs cannot change a unit test's result.
// Vitest loads `setupFiles` before test-file imports, so module files that
// read `getApiConfig()` at load time see this fixture.
// The values only: this file runs before each of the suite's 600+ spec files, so it imports nothing it does not need
// (./support/test-api-env-values says why).
import { Logger } from "@nestjs/common";

import { TEST_API_ENV } from "./support/test-api-env-values";

for (const [name, value] of Object.entries(TEST_API_ENV)) {
	process.env[name] = value;
}

// Nest's logger writes straight to stdout (Vitest cannot hold it back for a passing spec), so info and debug lines
// from code under test would flood every run. Warnings and errors still print; a spec that asserts a log line spies
// on `Logger.prototype`, which sees every level.
Logger.overrideLogger(["warn", "error", "fatal"]);
