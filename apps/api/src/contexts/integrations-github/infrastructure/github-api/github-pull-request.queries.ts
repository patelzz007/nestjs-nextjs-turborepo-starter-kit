// ============================================
// github-pull-request.queries.ts - The pull-request documents, sized by this API's contract
// ============================================
// `@kit/github` writes the page sizes a product shows (labels, requested reviewers, review comments) into three of its
// documents; this API's sizes are the shared contract's, so the documents and the contract can never disagree.

import { createPullRequestQueries, type PullRequestQueries } from "@kit/github";
import { GITHUB_PULL_REQUEST_LABELS_MAX, GITHUB_REQUESTED_REVIEWERS_MAX, GITHUB_REVIEW_COMMENTS_SHOWN_MAX } from "@workspace/shared";

const PULL_REQUEST_QUERIES: PullRequestQueries = createPullRequestQueries({
	labels: GITHUB_PULL_REQUEST_LABELS_MAX,
	requestedReviewers: GITHUB_REQUESTED_REVIEWERS_MAX,
	reviewCommentsShown: GITHUB_REVIEW_COMMENTS_SHOWN_MAX,
});

/** A page of the search the pull-request list is built from. */
export const GITHUB_PULL_REQUEST_SEARCH_QUERY: string = PULL_REQUEST_QUERIES.search;

/** One pull request with the first page of its conversation. */
export const GITHUB_PULL_REQUEST_DETAIL_QUERY: string = PULL_REQUEST_QUERIES.detail;

/** A later page of a pull request's conversation. */
export const GITHUB_PULL_REQUEST_TIMELINE_QUERY: string = PULL_REQUEST_QUERIES.timeline;
