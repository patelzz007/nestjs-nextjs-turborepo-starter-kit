import { describe, expect, it } from "vitest";

import {
	createPullRequestQueries,
	GITHUB_BRANCH_HEAD_QUERY,
	GITHUB_CONTENT_EDITS_QUERY,
	GITHUB_FILE_EXISTS_QUERY,
	GITHUB_NODE_BODY_HTML_QUERY,
	GITHUB_PULL_REQUEST_CHECKS_QUERY,
	GITHUB_PULL_REQUEST_COMMITS_QUERY,
	GITHUB_PULL_REQUEST_HEAD_QUERY,
	GITHUB_PULL_REQUEST_MERGEABILITY_QUERY,
	GITHUB_PULL_REQUEST_REVIEW_THREADS_QUERY,
	GITHUB_REPOSITORY_VISIBLE_QUERY,
	GITHUB_TIMELINE_ITEM_TYPES,
} from "../pull-request.queries";
import { GITHUB_COMMIT_HISTORY_QUERY, GITHUB_CONTRIBUTION_HISTORY_QUERY, GITHUB_REPOSITORY_SUMMARY_QUERY, GITHUB_VIEWER_REPOSITORIES_QUERY } from "../repository.queries";

const LIMITS = { labels: 7, requestedReviewers: 11, reviewCommentsShown: 3 };

describe("createPullRequestQueries", () => {
	const queries = createPullRequestQueries(LIMITS);

	it("writes the product's label page size into the search and the detail", () => {
		expect(queries.search).toContain("labels(first: 7)");
		expect(queries.detail).toContain("labels(first: 7)");
	});

	it("writes the requested-reviewer page size into the detail only", () => {
		expect(queries.detail).toContain("reviewRequests(first: 11)");
		expect(queries.search).not.toContain("reviewRequests");
		expect(queries.timeline).not.toContain("reviewRequests");
	});

	it("writes the review-comment page size into every conversation page", () => {
		expect(queries.detail).toContain("comments(first: 3)");
		expect(queries.timeline).toContain("comments(first: 3)");
	});

	it("asks for every conversation entry type the kit maps, and pages them by variable", () => {
		for (const document of [queries.detail, queries.timeline]) {
			expect(document).toContain(`itemTypes: [${GITHUB_TIMELINE_ITEM_TYPES.join(", ")}]`);
			expect(document).toContain("timelineItems(first: $first, after: $after");
		}
	});

	it("names each operation as GitHub's logs show it", () => {
		expect(queries.search).toMatch(/^\s*query PullRequestSearch\(/u);
		expect(queries.detail).toMatch(/^\s*query PullRequestDetail\(/u);
		expect(queries.timeline).toMatch(/^\s*query PullRequestTimeline\(/u);
	});

	it("answers the same text for the same limits (the documents are deterministic)", () => {
		expect(createPullRequestQueries(LIMITS)).toEqual(queries);
	});
});

describe("the static documents", () => {
	it.each([
		["PullRequestCommits", GITHUB_PULL_REQUEST_COMMITS_QUERY],
		["PullRequestReviewThreads", GITHUB_PULL_REQUEST_REVIEW_THREADS_QUERY],
		["PullRequestHead", GITHUB_PULL_REQUEST_HEAD_QUERY],
		["ContentEdits", GITHUB_CONTENT_EDITS_QUERY],
		["PullRequestMergeability", GITHUB_PULL_REQUEST_MERGEABILITY_QUERY],
		["PullRequestChecks", GITHUB_PULL_REQUEST_CHECKS_QUERY],
		["BranchHead", GITHUB_BRANCH_HEAD_QUERY],
		["FileExists", GITHUB_FILE_EXISTS_QUERY],
		["NodeBodyHtml", GITHUB_NODE_BODY_HTML_QUERY],
		["RepositoryVisible", GITHUB_REPOSITORY_VISIBLE_QUERY],
		["RepositorySummary", GITHUB_REPOSITORY_SUMMARY_QUERY],
		["RepositoryCommits", GITHUB_COMMIT_HISTORY_QUERY],
		["RepositoryContributions", GITHUB_CONTRIBUTION_HISTORY_QUERY],
		["ViewerRepositories", GITHUB_VIEWER_REPOSITORIES_QUERY],
	])("%s is one named operation whose values all travel as variables", (name, document) => {
		expect(document).toMatch(new RegExp(`^\\s*query ${name}\\(`, "u"));
		// Every value is a `$variable`: the text interpolates nothing a caller supplies.
		expect(document).not.toContain("undefined");
		expect(document).not.toMatch(/"\w+"/u);
	});
});
