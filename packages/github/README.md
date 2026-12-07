# `@kit/github`

GitHub's API as a product reads it. The fixed facts (REST and GraphQL endpoints, the API version, media types, the headers a client branches on); a zod wire schema for every REST and GraphQL answer the kit reads, so nothing touches an unparsed body; the GraphQL documents; and a response cache that answers fresh reads from memory, shares one request between concurrent misses, and serves a stale copy while GitHub is down or rate-limiting.

| | |
|---|---|
| **Runtime** | Node or any runtime with `fetch` (the kit itself sends nothing) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles (server-only kit: a token-bearing GitHub client never runs on a device) |

## Public exports

| Export | What it gives |
|---|---|
| Constants | `GITHUB_REST_API_URL`, `GITHUB_GRAPHQL_API_URL`, `GITHUB_REST_API_VERSION`, `GITHUB_JSON_MEDIA_TYPE`, `GITHUB_RAW_MEDIA_TYPE`, `GITHUB_HISTORY_PAGE_MAX`, and the `Link`, `Retry-After` and rate-limit-remaining header names |
| Wire schemas | `Github…WireSchema` for repositories, commits, contributor statistics, pull requests, reviews, timelines, checks, content edits; the GraphQL envelope and error; their inferred `…Wire` types |
| GraphQL documents | The fixed documents (`GITHUB_REPOSITORY_SUMMARY_QUERY`, `GITHUB_PULL_REQUEST_COMMITS_QUERY`, …) and `createPullRequestQueries(limits)` for the search, detail and timeline documents whose page sizes the product sets |
| `GithubResponseCache<V>` | Fresh / single-flight / stale-on-failure reads with prefix invalidation, over three ports: `GithubCacheClock`, `GithubCacheLog`, and `isTransientFailure(error)` |

## What the product supplies

| Piece | Why it is the product's |
|---|---|
| The HTTP transport (token, timeout, failure translation) | GitHub's failures become the product's own error classes and codes (rule R1: a kit never imports an application) |
| The mappers from wire values to its contract types | The contract is the product's |
| `PullRequestQueryLimits` (`labels`, `requestedReviewers`, `reviewCommentsShown`) | How much one page shows is a product decision |
| The cache's clock, log and transient-failure rule | Which errors may be answered from a stale copy depends on the product's error classes; a missing repository must never be |

## Using it

```ts
import { createPullRequestQueries, GithubResponseCache, GithubRepositorySummaryResponseWireSchema } from "@kit/github";

const queries = createPullRequestQueries({ labels: 10, requestedReviewers: 10, reviewCommentsShown: 3 });
const summaries = new GithubResponseCache<Summary>({ freshMs: 60_000, staleFallbackMs: 3_600_000, maxEntries: 200 }, { clock, log, isTransientFailure });
const summary = await summaries.read(`${owner}/${repo}`, async () => toSummary(GithubRepositorySummaryResponseWireSchema.parse(await post(query, variables))));
```

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Scripted-HTTP tests of the transport and clients stay in the application that owns them.
