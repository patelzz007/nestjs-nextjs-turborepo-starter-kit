import { describe, expect, it } from "vitest";

import { GITHUB_GRAPHQL_API_URL, GITHUB_REST_API_URL } from "../../constants";
import { GithubCommitFileWireSchema, GithubGraphqlErrorWireSchema, GithubRepositorySummaryResponseWireSchema } from "../github.wire-schemas";
import { GithubActorWireSchema, GithubPullRequestHeadResponseWireSchema, GithubPullRequestMergeabilityResponseWireSchema } from "../pull-requests.wire-schemas";

describe("the constants", () => {
	it("point GraphQL at the REST root's /graphql", () => {
		expect(GITHUB_GRAPHQL_API_URL).toBe(`${GITHUB_REST_API_URL}/graphql`);
	});
});

describe("the wire schemas", () => {
	it("strip fields the kit does not read, so GitHub adding fields never breaks a product", () => {
		const parsed = GithubGraphqlErrorWireSchema.parse({ type: "NOT_FOUND", message: "Could not resolve", path: ["repository"], locations: [] });
		expect(parsed).toEqual({ type: "NOT_FOUND", message: "Could not resolve" });
	});

	it("refuse a field the kit reads when it is missing or mistyped (never a silent undefined)", () => {
		expect(GithubCommitFileWireSchema.safeParse({ filename: "a.ts", status: "modified", additions: "1" }).success).toBe(false);
	});

	it("read a deleted account (`ghost`) as a null actor", () => {
		expect(GithubActorWireSchema.parse(null)).toBeNull();
		expect(GithubActorWireSchema.parse({ login: "octocat", avatarUrl: "https://avatars.githubusercontent.com/u/1" })).toEqual({
			login: "octocat",
			avatarUrl: "https://avatars.githubusercontent.com/u/1",
		});
	});

	it("wrap every pull-request query the same way: a hidden pull request or repository is null, errors ride alongside", () => {
		expect(GithubPullRequestHeadResponseWireSchema.parse({ data: { repository: { pullRequest: { headRefOid: "abc" } } } }).data?.repository?.pullRequest).toEqual({
			headRefOid: "abc",
		});
		expect(GithubPullRequestHeadResponseWireSchema.parse({ data: { repository: { pullRequest: null } } }).data?.repository?.pullRequest).toBeNull();
		expect(GithubPullRequestHeadResponseWireSchema.parse({ data: { repository: null } }).data?.repository).toBeNull();
		expect(GithubPullRequestHeadResponseWireSchema.parse({ errors: [{ type: "RATE_LIMITED", message: "slow down" }] }).errors).toHaveLength(1);
	});

	it("keep the enums GitHub's GraphQL schema documents", () => {
		const parsed = GithubPullRequestMergeabilityResponseWireSchema.safeParse({
			data: {
				repository: {
					mergeCommitAllowed: true,
					squashMergeAllowed: true,
					rebaseMergeAllowed: false,
					deleteBranchOnMerge: false,
					viewerDefaultMergeMethod: "SQUASH",
					pullRequest: { mergeable: "SOMETHING_NEW", mergeStateStatus: "CLEAN", headRefOid: "abc", headRefName: "main", isCrossRepository: false },
				},
			},
		});
		expect(parsed.success).toBe(false);
	});

	it("parse a repository summary as GitHub answers it", () => {
		const parsed = GithubRepositorySummaryResponseWireSchema.safeParse({ data: { repository: null } });
		expect(parsed.success).toBe(true);
	});
});
