import { config as baseConfig } from "@workspace/oxlint-config/base";
import { composeConfigs } from "@kit/config/oxlint/compose";
import { requireDesignDocConfig } from "@kit/config/oxlint/package";

/** packages/docs-content: the shared base rules and the design-documentation rule (D-03). */
export default composeConfigs(baseConfig, { overrides: [requireDesignDocConfig] });
