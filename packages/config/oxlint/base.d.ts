import type { OxlintConfig } from "oxlint";

import type { NamingConventionOption } from "./types.js";

export declare const SOURCE_FILES: string[];
export declare const TYPESCRIPT_FILES: string[];
export declare const JAVASCRIPT_FILES: string[];
export declare const NAMING_CONVENTION: NamingConventionOption[];
/** The kit's base config: TypeScript, type safety and naming. Import boundaries are each repository's own. */
export declare const config: OxlintConfig;
