import { describe, expect, it } from "vitest";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { GithubPullRequestNotFoundError, GithubResponseError } from "../../../application/errors/github.errors";
import { toBodyImages, AS_GITHUB_SERVES } from "../github-body-images";
import { GithubHttpTransport, type GithubCredential, type GithubFetch } from "../github-http.transport";
import { GithubPullRequestClient } from "../github-pull-request.client";
import type { GithubSubmittedReviewWire } from "../github-pull-requests.wire-schemas";
import { toMergeOptions, toPullRequestCommitPage, toPullRequestDetail, toReviewThreadList, toSubmittedReview, toTimelineItem } from "../github-pull-requests.mappers";
import { actorWire, CREATED_AT, CREATED_AT_MS, detailWire, HEAD_SHA, mergeStateWire, PULL_REQUEST, reviewThreadWire } from "./github-pull-request-wire.builders";

const LINKED: GithubCredential = { source: "linked", token: "github_pat_linked" };

describe("the pull-request mappers' remaining shapes", () => {
	it("dates a submitted review by GitHub's time when it gives one", () => {
		const review: GithubSubmittedReviewWire = {
			node_id: "PRR_1",
			user: null,
			body: null,
			state: "APPROVED",
			submitted_at: CREATED_AT,
			html_url: "https://github.com/o/r/pull/1#pullrequestreview-1",
		};

		expect(toSubmittedReview(review, 0)).toMatchObject({ submittedAt: CREATED_AT_MS });
	});

	it("names a commit's author by name, else login, else as unknown; and a review request with no reviewer as no one", () => {
		const commit = (author: { name: string | null; user: ReturnType<typeof actorWire> | null } | null): object =>
			toTimelineItem(
				{ __typename: "PullRequestCommit", commit: { oid: HEAD_SHA, abbreviatedOid: "4f2a9c1", messageHeadline: "Fix", committedDate: CREATED_AT, author } },
				AS_GITHUB_SERVES,
			);

		expect(commit({ name: null, user: actorWire("octocat") })).toMatchObject({ commit: { author: { name: "octocat", login: "octocat" } } });
		expect(commit(null)).toMatchObject({ commit: { author: { login: null, avatarUrl: null } } });
		expect(toTimelineItem({ __typename: "ReviewRequestedEvent", actor: null, createdAt: CREATED_AT, requestedReviewer: null }, AS_GITHUB_SERVES)).toMatchObject({
			kind: "reviewRequested",
			detail: null,
		});
	});

	it("reads no requested reviewers and no head owner when GitHub leaves them out", () => {
		const detail = toPullRequestDetail(detailWire({ reviewRequests: null, isCrossRepository: true, headRepositoryOwner: null }), AS_GITHUB_SERVES);

		expect(detail).toMatchObject({ requestedReviewers: [], headOwner: null });
	});

	it("names the next page of commits, reads each thread's side, and offers no default merge method when none is allowed", () => {
		expect(toPullRequestCommitPage({ totalCount: 30, pageInfo: { hasNextPage: true, endCursor: "c2" }, nodes: [] })).toStrictEqual({
			items: [],
			nextCursor: "c2",
			totalCount: 30,
		});
		expect(
			toReviewThreadList(
				{ headRefOid: HEAD_SHA, reviewThreads: { totalCount: 2, nodes: [reviewThreadWire({ diffSide: "LEFT" }), reviewThreadWire({ diffSide: "RIGHT" })] } },
				AS_GITHUB_SERVES,
			),
		).toMatchObject({ threads: [{ side: "left" }, { side: "right" }] });
		expect(toMergeOptions(mergeStateWire({}, { mergeCommitAllowed: false, squashMergeAllowed: false, rebaseMergeAllowed: false }))).toMatchObject({
			methods: [],
			defaultMethod: null,
		});
	});

	it("keeps a picture without a class", () => {
		expect(toBodyImages('<p><img src="https://camo.githubusercontent.com/abc" alt="a"></p>', "IC_node", AS_GITHUB_SERVES)).toHaveLength(1);
	});
});

describe("GithubPullRequestClient's last fallbacks", () => {
	function answering(body: object): GithubPullRequestClient {
		const fetchGithub: GithubFetch = (): Promise<Response> =>
			Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
		return new GithubPullRequestClient(new GithubHttpTransport(createTestTypedConfig({}), fetchGithub));
	}

	it("reads a commit's link header before its body, and no checks when the head commit has none", async () => {
		await expect(answering({}).fetchCommit(LINKED, { ...PULL_REQUEST, sha: HEAD_SHA })).rejects.toBeInstanceOf(GithubResponseError);

		await expect(
			answering({ data: { repository: { pullRequest: { commits: { nodes: [{ commit: { statusCheckRollup: null } }] } } } } }).fetchChecks(LINKED, PULL_REQUEST),
		).resolves.toBeNull();
		await expect(answering({ data: null }).fetchChecks(LINKED, PULL_REQUEST)).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
	});
});
