// ============================================
// queries/repository.queries.ts - The GraphQL documents for a repository and its history
// ============================================
// Static text: every value travels as a GraphQL variable, never interpolated.
// Each field read here has a matching entry in `wire/github.wire-schemas.ts`.

/**
 * A repository's summary: counts, primary language, default branch and its commit total, and the `$languages`
 * largest languages (the caller passes how many it shows).
 */
export const GITHUB_REPOSITORY_SUMMARY_QUERY = `
query RepositorySummary($owner: String!, $name: String!, $languages: Int!) {
  repository(owner: $owner, name: $name) {
    description
    url
    stargazerCount
    forkCount
    watchers { totalCount }
    issues(states: OPEN) { totalCount }
    primaryLanguage { name }
    pushedAt
    defaultBranchRef {
      name
      target { ... on Commit { history { totalCount } } }
    }
    languages(first: $languages, orderBy: { field: SIZE, direction: DESC }) {
      edges { size node { name color } }
    }
  }
}`;

/** One page (`$first` after `$after`) of the default branch's history, with each commit's line and file counts. */
export const GITHUB_COMMIT_HISTORY_QUERY = `
query RepositoryCommits($owner: String!, $name: String!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef {
      target {
        ... on Commit {
          history(first: $first, after: $after) {
            totalCount
            pageInfo { hasNextPage endCursor }
            nodes {
              oid
              abbreviatedOid
              messageHeadline
              url
              committedDate
              additions
              deletions
              changedFilesIfAvailable
              author { name user { login avatarUrl } }
            }
          }
        }
      }
    }
  }
}`;

/**
 * One page of the default branch's history as contribution totals need it:
 * each commit's line counts, its parent count (merge commits are not credited,
 * as in GitHub's statistics) and the GitHub account of its author.
 */
export const GITHUB_CONTRIBUTION_HISTORY_QUERY = `
query RepositoryContributions($owner: String!, $name: String!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef {
      target {
        ... on Commit {
          history(first: $first, after: $after) {
            pageInfo { hasNextPage endCursor }
            nodes {
              additions
              deletions
              parents { totalCount }
              author { user { login avatarUrl url } }
            }
          }
        }
      }
    }
  }
}`;

/**
 * The token account's own public, non-fork repositories and the public
 * repositories it recently contributed commits or pull requests to (GitHub
 * keeps roughly the last year for `repositoriesContributedTo`).
 */
export const GITHUB_VIEWER_REPOSITORIES_QUERY = `
query ViewerRepositories($first: Int!) {
  viewer {
    login
    repositories(first: $first, privacy: PUBLIC, ownerAffiliations: [OWNER], isFork: false, orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes { name owner { login } pushedAt }
    }
    repositoriesContributedTo(
      first: $first
      privacy: PUBLIC
      includeUserRepositories: false
      contributionTypes: [COMMIT, PULL_REQUEST]
      orderBy: { field: PUSHED_AT, direction: DESC }
    ) {
      nodes { name owner { login } pushedAt }
    }
  }
}`;
