// ============================================
// github-response-cache.dependencies.ts - What this API hands every @kit/github response cache
// ============================================
// The kit's cache asks three things of the product: its clock, where warnings
// go, and which failures are "GitHub is having a bad moment" (only those may be
// answered from a stale copy). This API's answer to the last one is its own
// `isGithubTransientFailure` — the error classes stay in the application.

import type { GithubCacheLog, GithubResponseCacheDependencies } from "@kit/github";

import { isGithubTransientFailure } from "../../application/errors/github.errors";
import type { GithubClock } from "../../application/ports/github-clock.port";

/**
 * The dependencies for a `GithubResponseCache`, bound to this API's transient-failure rule.
 *
 * **Design:** factory binding the application's strategy (which errors are transient) to the kit's port; the kit
 * never imports an application error class.
 *
 * **How to use:** `const dependencies = githubResponseCacheDependencies(clock, this.logger);` then
 * `new GithubResponseCache<Answer>(options, dependencies)` for each kind of answer.
 *
 * **Where to use:** in the GitHub adapters' constructors (the pull-request cache, the contributions adapter).
 */
export function githubResponseCacheDependencies(clock: GithubClock, log: GithubCacheLog): GithubResponseCacheDependencies {
	return { clock, log, isTransientFailure: isGithubTransientFailure };
}
