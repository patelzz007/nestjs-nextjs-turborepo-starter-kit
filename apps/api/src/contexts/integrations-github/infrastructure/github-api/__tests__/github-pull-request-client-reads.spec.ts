import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { GithubContentNotFoundError, GithubPullRequestNotFoundError, GithubResponseError } from "../../../application/errors/github.errors";
import { GithubHttpTransport, type GithubCredential, type GithubFetch } from "../github-http.transport";
import { GITHUB_TOKEN_EXPIRATION_HEADER, GithubPullRequestClient, parseTokenExpiration } from "../github-pull-request.client";
import { HEAD_SHA, PULL_REQUEST } from "./github-pull-request-wire.builders";

const LINKED: GithubCredential = { source: "linked", token: "github_pat_linked" };
const NO_MORE_PAGES = { hasNextPage: false, endCursor: null };
const USER = { id: 583231, login: "octocat", avatar_url: "https://avatars.githubusercontent.com/u/583231" };
const SERVER_ERROR = 500;

function json(body: object, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

/** A client over GitHub answering every request with `answer()`. */
function clientAnswering(answer: () => Response): GithubPullRequestClient {
	const fetchGithub: GithubFetch = (): Promise<Response> => Promise.resolve(answer());
	return new GithubPullRequestClient(new GithubHttpTransport(createTestTypedConfig({}), fetchGithub));
}

/** A GraphQL answer about the pull request (null: GitHub shows no such pull request). */
function pullRequestAnswer(pullRequest: object | null): () => Response {
	return (): Response => json({ data: { repository: { pullRequest } } });
}

let warnings: string[];

beforeEach(() => {
	warnings = [];
	vi.spyOn(Logger.prototype, "warn").mockImplementation((message: string): void => {
		warnings.push(message);
	});
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("GithubPullRequestClient's reads", () => {
	it("reads a token's owner, warning about an expiry it cannot read, and none when GitHub sends none", async () => {
		const unreadable = clientAnswering((): Response => json(USER, 200, { [GITHUB_TOKEN_EXPIRATION_HEADER]: "next tuesday" }));
		const lasting = clientAnswering((): Response => json(USER));

		await expect(unreadable.fetchTokenOwner(LINKED)).resolves.toStrictEqual({ user: USER, tokenExpiresAt: null });
		await expect(lasting.fetchTokenOwner(LINKED)).resolves.toStrictEqual({ user: USER, tokenExpiresAt: null });
		expect(warnings).toStrictEqual(["GitHub sent a token expiry this client cannot read: next tuesday"]);
	});

	it("reads no expiry from a header in the right format naming no real time", () => {
		expect(parseTokenExpiration("2026-13-45 99:99:99 UTC")).toBeNull();
	});

	it("answers an empty page when the search finds nothing", async () => {
		await expect(clientAnswering((): Response => json({ data: null })).searchPullRequests(LINKED, "is:pr", null)).resolves.toStrictEqual({
			issueCount: 0,
			pageInfo: NO_MORE_PAGES,
			nodes: [],
		});
	});

	it("reads a page of the timeline, of the commits, the head commit and the review threads", async () => {
		const timeline = { pageInfo: NO_MORE_PAGES, nodes: [] };
		const commits = { totalCount: 0, pageInfo: NO_MORE_PAGES, nodes: [] };
		const threads = { headRefOid: HEAD_SHA, reviewThreads: { totalCount: 0, nodes: [] } };

		await expect(clientAnswering(pullRequestAnswer({ timelineItems: timeline })).fetchTimeline(LINKED, PULL_REQUEST, "cursor")).resolves.toStrictEqual(timeline);
		await expect(clientAnswering(pullRequestAnswer({ commits })).fetchCommits(LINKED, PULL_REQUEST, null)).resolves.toStrictEqual(commits);
		await expect(clientAnswering(pullRequestAnswer({ headRefOid: HEAD_SHA })).fetchHeadSha(LINKED, PULL_REQUEST)).resolves.toBe(HEAD_SHA);
		await expect(clientAnswering(pullRequestAnswer(threads)).fetchReviewThreads(LINKED, PULL_REQUEST)).resolves.toStrictEqual(threads);
	});

	it("answers 404 for each read when GitHub shows no such pull request, or no repository at all", async () => {
		const missing = clientAnswering(pullRequestAnswer(null));
		const noData = clientAnswering((): Response => json({ data: null }));

		await expect(missing.fetchTimeline(LINKED, PULL_REQUEST, null)).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
		await expect(noData.fetchTimeline(LINKED, PULL_REQUEST, null)).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
		await expect(missing.fetchCommits(LINKED, PULL_REQUEST, null)).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
		await expect(noData.fetchCommits(LINKED, PULL_REQUEST, null)).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
		await expect(missing.fetchHeadSha(LINKED, PULL_REQUEST)).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
		await expect(noData.fetchHeadSha(LINKED, PULL_REQUEST)).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
		await expect(missing.fetchReviewThreads(LINKED, PULL_REQUEST)).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
		await expect(noData.fetchReviewThreads(LINKED, PULL_REQUEST)).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
		await expect(clientAnswering((): Response => json({ data: { repository: null } })).fetchMergeState(LINKED, PULL_REQUEST)).rejects.toBeInstanceOf(
			GithubPullRequestNotFoundError,
		);
	});

	it("reads the files and a commit as complete when GitHub names no next page", async () => {
		const reader = clientAnswering((): Response => json([]));

		await expect(reader.fetchFiles(LINKED, PULL_REQUEST, 1)).resolves.toStrictEqual({ files: [], hasNextPage: false });
	});

	it("reads no checks for a pull request without commits, and passes on a failure that is not GitHub hiding them", async () => {
		await expect(clientAnswering(pullRequestAnswer({ commits: { nodes: [] } })).fetchChecks(LINKED, PULL_REQUEST)).resolves.toBeNull();
		await expect(clientAnswering((): Response => json({}, SERVER_ERROR)).fetchChecks(LINKED, PULL_REQUEST)).rejects.toBeInstanceOf(GithubResponseError);
	});

	it("reads a node's rendered body, and answers 404 for a node that has none", async () => {
		await expect(clientAnswering((): Response => json({ data: { node: { bodyHTML: "<p>Hi</p>" } } })).fetchBodyHtml(LINKED, "IC_node")).resolves.toBe("<p>Hi</p>");
		await expect(clientAnswering((): Response => json({ data: { node: null } })).fetchBodyHtml(LINKED, "IC_node")).rejects.toBeInstanceOf(GithubContentNotFoundError);
	});
});
