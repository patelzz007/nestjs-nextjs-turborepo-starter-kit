import { config as baseConfig } from "@workspace/oxlint-config/base";
import { composeConfigs } from "@kit/config/oxlint/compose";

/** packages/tooling: the shared base rules. */
export default composeConfigs(baseConfig, {});
