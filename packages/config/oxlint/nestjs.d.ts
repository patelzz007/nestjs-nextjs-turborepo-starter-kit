import type { OxlintConfig } from "oxlint";

import type { NamingConventionOption } from "./types.js";

export declare const NESTJS_NAMING_CONVENTION: NamingConventionOption[];
/** The NestJS config: base plus the NestJS rules; a repository adds its own import boundaries. */
export declare const nestjsConfig: OxlintConfig;
