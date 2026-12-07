import type { OxlintConfig, OxlintOverride } from "oxlint";

import type { RestrictedImportPattern } from "./types.js";

/** The patterns a public package's source may never import (`@workspace/*`, a climb into `apps/` or `packages/`). */
export declare const PUBLIC_PACKAGE_RESTRICTED_IMPORT_PATTERNS: RestrictedImportPattern[];
/** The override that applies those patterns to every source file of a public package. */
export declare const publicPackageImportBoundaryConfig: OxlintOverride;
/** A public kit package without NestJS code: base rules, the API's naming convention, the public package boundary, the design-doc rule. */
export declare const publicPackageConfig: OxlintConfig;
/** A public kit package with NestJS code: the NestJS preset, the public package boundary and the design-doc rule. */
export declare const publicNestjsPackageConfig: OxlintConfig;
/** The override that switches on `workspace/require-design-doc` for a package's source (tests exempt); every public preset composes it. */
export declare const requireDesignDocConfig: OxlintOverride;
/** The override that gives an Effect kit's TypeScript files the Effect variant of the restricted-syntax rule. */
export declare const effectRestrictedSyntaxConfig: OxlintOverride;
/** A public kit package written with Effect (decision E2): `publicPackageConfig` plus the Effect `never` exemption. */
export declare const publicEffectPackageConfig: OxlintConfig;
