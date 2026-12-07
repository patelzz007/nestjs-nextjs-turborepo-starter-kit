import { composeConfigs } from "@kit/config/oxlint/compose";
import { nestjsConfig as kitNestjsConfig } from "@kit/config/oxlint/nestjs";

import { apiArchitectureBoundaryConfigs, backendImportBoundaryConfig, universalImportBoundaryConfig } from "./import-boundaries.js";

/**
 * The oxlint configuration for this repository's NestJS application (apps/api): the kit's NestJS preset
 * (`@kit/config/oxlint/nestjs`), then the universal, backend and DDD layer import boundaries (§12.1).
 * Later overrides replace `workspace/restricted-imports`, and each one repeats the universal and backend
 * patterns.
 */
export const nestjsConfig = composeConfigs(kitNestjsConfig, {
	overrides: [universalImportBoundaryConfig, backendImportBoundaryConfig, ...apiArchitectureBoundaryConfigs],
});
