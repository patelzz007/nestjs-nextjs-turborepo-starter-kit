// ============================================
// github-cache.constants.ts - How this API caches GitHub's answers
// ============================================
// The API's own cache policy for the GitHub integration (the facts of GitHub's API are `@kit/github`'s constants).

const MS_PER_HOUR = 60 * 60 * 1_000;

/**
 * How long after its cache lifetime an answer may still be served when GitHub
 * is unreachable, slow or rate-limited — a stale profile beats an error.
 */
export const GITHUB_STALE_FALLBACK_MS = MS_PER_HOUR;

/**
 * Most cached answers per kind (summary, commit page, contributors) per API
 * instance. Commit pages are keyed by cursor, so this bounds memory however
 * far back clients page; the oldest answer is evicted first.
 */
export const GITHUB_CACHE_MAX_ENTRIES = 500;

/**
 * Most cached commit answers per API instance. A commit carries its diff (up
 * to `GITHUB_COMMIT_DIFF_MAX_LENGTH` characters), so far fewer are kept than
 * of the small answers.
 */
export const GITHUB_COMMIT_CACHE_MAX_ENTRIES = 50;
