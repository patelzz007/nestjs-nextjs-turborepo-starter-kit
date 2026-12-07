import { composeConfigs } from "@kit/config/oxlint/compose";
import { config as baseConfig } from "@workspace/oxlint-config/base";
import { backendImportBoundaryConfig } from "@workspace/oxlint-config/import-boundaries";

/** packages/analytics-inbox: base rules and the backend import boundaries. */
export default composeConfigs(baseConfig, { overrides: [backendImportBoundaryConfig] });
