import { config as kitBaseConfig } from "@kit/config/oxlint/base";
import { composeConfigs } from "@kit/config/oxlint/compose";

import { universalImportBoundaryConfig } from "./import-boundaries.js";

/**
 * The oxlint configuration every workspace of this repository composes (directly, or through react-internal /
 * next / nestjs / react-native) with `composeConfigs`: the kit's base rules (`@kit/config/oxlint/base`: type
 * safety, naming, the restricted syntax) plus this repository's universal import boundary, which names its own
 * apps and packages.
 */
export const config = composeConfigs(kitBaseConfig, {
	overrides: [universalImportBoundaryConfig],
});
