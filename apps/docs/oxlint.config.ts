import { composeConfigs } from "@kit/config/oxlint/compose";
import { requireDesignDocConfig } from "@kit/config/oxlint/package";
import { config } from "@workspace/oxlint-config/react-internal";

/**
 * apps/docs: the React rules, plus the design-doc rule on every non-test file; the Start build output and the
 * generated route tree are not source.
 */
export default composeConfigs(config, {
	ignorePatterns: ["dist/**", ".output/**", ".tanstack/**", "src/routeTree.gen.ts"],
	overrides: [requireDesignDocConfig],
});
