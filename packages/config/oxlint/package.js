import { config as baseConfig, NAMING_CONVENTION, SOURCE_FILES, TYPESCRIPT_FILES } from "./base.js";
import { composeConfigs } from "./compose.js";
import { nestjsConfig } from "./nestjs.js";
import { effectRestrictedSyntaxRules } from "./restricted-syntax-rules.js";

/**
 * The import boundary every public kit package obeys (packages plan R1, R2, R14).
 *
 * A public package is installed from npm by products that have never seen the repository it was built in, so it
 * may depend only on other public packages and npm:
 *
 * - never on a private workspace package (`@workspace/*`): those are not published, and an import of one breaks
 *   on the first install outside this repository (R1);
 * - never on an app, by name or by a relative path that climbs into `apps/` or another package (R2);
 * - never on a private workspace's config (R14): its tsconfig and lint config come from `@kit/config` only, which
 *   `pnpm tools scaffold-package` writes and a repository guard test checks.
 */

/** The patterns a public package's source may never import. */
export const PUBLIC_PACKAGE_RESTRICTED_IMPORT_PATTERNS = [
	{
		regex: "^@workspace/",
		message:
			"A public package depends only on public packages and npm (packages plan R1). `@workspace/*` packages are private and never published: move what you need into a public package first, or keep this code in the app.",
	},
	{
		regex: "^\\.{1,2}/(.*/)?(apps|packages)/",
		message:
			"A public package never reaches into an app or another package by a relative path (packages plan R2). Depend on the other public package and import its public entry point.",
	},
];

/** The override that applies {@link PUBLIC_PACKAGE_RESTRICTED_IMPORT_PATTERNS} to every source file. */
export const publicPackageImportBoundaryConfig = {
	files: SOURCE_FILES,
	rules: {
		"workspace/restricted-imports": ["error", { patterns: PUBLIC_PACKAGE_RESTRICTED_IMPORT_PATTERNS }],
	},
};

/**
 * The repository's naming for every public package: private members carry a leading underscore, NestJS packages
 * included (`private readonly _cache: CacheService`). The owner chose one convention for all published code over
 * keeping moves byte-identical (2026-12-03), so code moved out of the API has its private members renamed.
 */
const publicPackageNamingConfig = { files: TYPESCRIPT_FILES, rules: { "workspace/naming-convention": ["error", ...NAMING_CONVENTION] } };

/**
 * The override that switches on `workspace/require-design-doc` (decision E7): every function, class and method in the
 * package's source carries a documentation block with its **Design:** note, and exported ones their **How to use:**
 * and **Where to use:** too. Tests are exempt (their `describe`/`it` names document them).
 *
 * Every public package preset composes it (D-01, 2026-12-06: every kit is documented), so a new kit is held to the
 * standard from its first file.
 *
 * Design: SRP — one override owns the rule; the presets compose it rather than restating it.
 */
export const requireDesignDocConfig = {
	files: TYPESCRIPT_FILES,
	excludeFiles: ["**/__tests__/**", "**/*.test.ts", "**/*.spec.ts"],
	rules: { "workspace/require-design-doc": "error" },
};

/** The config of a public kit package without NestJS code: the base rules, the public package boundary and the design-doc rule. */
export const publicPackageConfig = composeConfigs(baseConfig, { overrides: [publicPackageNamingConfig, publicPackageImportBoundaryConfig, requireDesignDocConfig] });

/** The config of a public kit package with NestJS code: the NestJS preset, the repository's naming, the public package boundary and the design-doc rule. */
export const publicNestjsPackageConfig = composeConfigs(nestjsConfig, { overrides: [publicPackageNamingConfig, publicPackageImportBoundaryConfig, requireDesignDocConfig] });

/**
 * The override that gives an Effect kit's TypeScript files {@link effectRestrictedSyntaxRules}: the strict rule with
 * one more exemption, `never` as a type argument of a qualified Effect type (decision E2). It comes after the base
 * override, so it replaces the strict entry for these files only.
 */
export const effectRestrictedSyntaxConfig = { files: TYPESCRIPT_FILES, rules: { "workspace/restricted-syntax": effectRestrictedSyntaxRules } };

/**
 * The config of a public kit package written with Effect (ADR "Effect at the vendor edge"): {@link publicPackageConfig}
 * plus {@link effectRestrictedSyntaxConfig}. Only packages that depend on `effect` use it.
 *
 * Design: OCP — Effect kits extend the public package config by composition; no other package's rules change.
 */
export const publicEffectPackageConfig = composeConfigs(baseConfig, {
	overrides: [publicPackageNamingConfig, publicPackageImportBoundaryConfig, requireDesignDocConfig, effectRestrictedSyntaxConfig],
});
