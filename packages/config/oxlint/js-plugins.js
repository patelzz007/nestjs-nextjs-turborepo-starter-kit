import { fileURLToPath } from "node:url";

/**
 * The JS plugins the shared configs load, as absolute paths.
 *
 * Oxlint resolves a `jsPlugins` specifier from the directory of the config it
 * is running (the workspace's `oxlint.config.ts`), so a package name would only
 * load in workspaces that happen to depend on it. Resolving here, from this
 * package (which declares every plugin as a dependency), keeps ownership in one
 * place: a workspace depends on `@kit/config` and nothing else.
 */

/** @param {string} specifier */
function resolvePlugin(specifier) {
	return fileURLToPath(import.meta.resolve(specifier));
}

/** The kit's own rules (`workspace/*`). */
export const WORKSPACE_PLUGIN = { name: "workspace", specifier: fileURLToPath(new URL("./plugin/index.js", import.meta.url)) };

/** `turbo/no-undeclared-env-vars`. */
export const TURBO_PLUGIN = { name: "turbo", specifier: resolvePlugin("eslint-plugin-turbo") };

/** @darraghor/eslint-plugin-nestjs-typed (`nestjs/*`). */
export const NESTJS_PLUGIN = { name: "nestjs", specifier: resolvePlugin("@darraghor/eslint-plugin-nestjs-typed") };
