// ============================================
// constants.ts - Fixed facts of GitHub's API
// ============================================
// The values that only change when GitHub does (or with the code that relies on them). Operator-tunable values
// (token, repositories, timeout, cache lifetime) are the product's configuration, never constants here.

/** GitHub's REST API root. */
export const GITHUB_REST_API_URL = "https://api.github.com";

/** GitHub's GraphQL endpoint — one request answers a summary or a commit page with line counts. */
export const GITHUB_GRAPHQL_API_URL = `${GITHUB_REST_API_URL}/graphql`;

/** The REST API version this client is written against (`X-GitHub-Api-Version`). */
export const GITHUB_REST_API_VERSION = "2022-11-28";

/** GitHub's JSON media type (`Accept`). */
export const GITHUB_JSON_MEDIA_TYPE = "application/vnd.github+json";

/** Asks GitHub's contents API for a file's own bytes instead of its JSON description. */
export const GITHUB_RAW_MEDIA_TYPE = "application/vnd.github.raw+json";

/** GitHub's largest GraphQL history page — a history is read in pages at most this size. */
export const GITHUB_HISTORY_PAGE_MAX = 100;

/** GitHub's `Link` header: a commit with more files than one page names the next page `rel="next"`. */
export const GITHUB_LINK_HEADER = "link";

/** The `Retry-After` / `X-RateLimit-Remaining` headers GitHub sets when a rate limit is used up. */
export const GITHUB_RETRY_AFTER_HEADER = "retry-after";
export const GITHUB_RATE_LIMIT_REMAINING_HEADER = "x-ratelimit-remaining";
