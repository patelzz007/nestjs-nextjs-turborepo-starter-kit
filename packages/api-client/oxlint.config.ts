import { composeConfigs } from "@kit/config/oxlint/compose";
import { requireDesignDocConfig } from "@kit/config/oxlint/package";
import { apiClientBoundaryConfigs } from "@workspace/oxlint-config/import-boundaries";
import { config } from "@workspace/oxlint-config/react-internal";

/**
 * packages/api-client: the React library rules, its portability boundaries (runs in the Next apps AND React Native),
 * and the design-documentation rule (D-03).
 */
export default composeConfigs(config, {
	overrides: [...apiClientBoundaryConfigs, requireDesignDocConfig],
});
