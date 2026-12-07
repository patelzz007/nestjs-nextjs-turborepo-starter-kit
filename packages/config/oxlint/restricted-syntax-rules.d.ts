import type { RestrictedSyntaxOption } from "./types.js";

/** Every restricted-syntax selector, as one `workspace/restricted-syntax` rule entry: `["error", ...options]`. */
export declare const restrictedSyntaxRules: ["error", ...RestrictedSyntaxOption[]];
/** The Effect kits' variant: the same rule, with `never` also allowed as a type argument of a qualified Effect type. */
export declare const effectRestrictedSyntaxRules: ["error", ...RestrictedSyntaxOption[]];
