// @kit/magic-link — passwordless sign-in by email: a single-use link with a typed-code fallback, its secrets, the
// repository port, the table's security declaration and a seed builder. Server-only; the wire shapes are
// `@kit/magic-link/contracts` and the model is `@kit/magic-link/prisma`.

export * from "./contracts/index";
export { CorruptMagicLinkError, DEFAULT_MAGIC_LINK_TTL_MS, MAX_MAGIC_LINK_CODE_ATTEMPTS, MagicLink, type MagicLinkIssue, type MagicLinkState } from "./magic-link";
export { MagicLinkIssuer, type MagicLinkSecrets } from "./magic-link-issuer";
export type { MagicLinkRepository } from "./magic-link.repository";
export { MAGIC_LINK_TOKEN_POLICIES, type MagicLinkTokenPolicy } from "./security";
export { magicLinkSeedRow, type MagicLinkSeed, type MagicLinkSeedOutcome, type MagicLinkSeedRow } from "./seed";
