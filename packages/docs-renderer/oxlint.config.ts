import { config as baseConfig } from "@workspace/oxlint-config/base";
import { composeConfigs } from "@kit/config/oxlint/compose";
import { requireDesignDocConfig } from "@kit/config/oxlint/package";

/**
 * packages/docs-renderer: base rules (it renders React to static markup but ships no components of its own), plus
 * the design-doc rule on every non-test file.
 */
export default composeConfigs(baseConfig, { overrides: [requireDesignDocConfig] });
