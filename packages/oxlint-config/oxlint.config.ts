import { composeConfigs } from "@kit/config/oxlint/compose";

import { config as baseConfig } from "./base.js";

/** packages/oxlint-config lints itself with the base rules (its files are Node ESM). */
export default composeConfigs(baseConfig, {
	env: { node: true },
});
