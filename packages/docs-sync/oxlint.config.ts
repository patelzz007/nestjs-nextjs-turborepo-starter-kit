import { config as baseConfig } from "@workspace/oxlint-config/base";
import { composeConfigs } from "@kit/config/oxlint/compose";
import { requireDesignDocConfig } from "@kit/config/oxlint/package";

/** packages/docs-sync: the shared base rules, plus the design-doc rule on every non-test file. */
export default composeConfigs(baseConfig, { overrides: [requireDesignDocConfig] });
