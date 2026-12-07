import { config as baseConfig } from "./oxlint/base.js";
import { composeConfigs } from "./oxlint/compose.js";
import { publicPackageImportBoundaryConfig } from "./oxlint/package.js";

/** packages/config lints itself with its own base rules and the public package boundary (its files are Node ESM). */
export default composeConfigs(baseConfig, {
	env: { node: true },
	overrides: [publicPackageImportBoundaryConfig],
});
