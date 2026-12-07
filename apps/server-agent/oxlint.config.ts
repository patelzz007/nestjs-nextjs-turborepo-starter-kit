import { config as baseConfig } from "@workspace/oxlint-config/base";
import { composeConfigs } from "@kit/config/oxlint/compose";
import { requireDesignDocConfig } from "@kit/config/oxlint/package";
import { backendImportBoundaryConfig } from "@workspace/oxlint-config/import-boundaries";

/**
 * apps/server-agent: base rules, a process that may log to stdout, the backend import boundaries, the env boundary
 * (only src/env.ts reads process.env), and the design-documentation rule (D-03).
 */
export default composeConfigs(baseConfig, {
	overrides: [
		requireDesignDocConfig,
		{
			files: ["src/**/*.ts"],
			rules: { "no-console": ["error", { allow: ["log", "warn", "error"] }] },
		},
		backendImportBoundaryConfig,
		{
			files: ["src/**/*.ts"],
			excludeFiles: ["src/env.ts"],
			rules: {
				"no-restricted-properties": [
					"error",
					{
						object: "process",
						property: "env",
						message: "Read configuration through loadAgentEnv() (src/env.ts), never process.env directly.",
					},
				],
			},
		},
	],
});
