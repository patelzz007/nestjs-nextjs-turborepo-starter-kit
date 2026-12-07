import { config as baseConfig } from "@workspace/oxlint-config/base";
import { composeConfigs } from "@kit/config/oxlint/compose";
import { requireDesignDocConfig } from "@kit/config/oxlint/package";

/** @workspace/demo-accounts: the repository's base rules plus the design-documentation rule (8.B). */
export default composeConfigs(baseConfig, { overrides: [requireDesignDocConfig] });
