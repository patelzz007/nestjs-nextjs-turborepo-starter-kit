import { describe, expect, it } from "vitest";

import { GithubRepositoryFileSchema, SubmitGithubPullRequestReviewSchema } from "../github-pull-requests";

describe("GithubRepositoryFileSchema", () => {
	const file = { owner: "acme", repository: "rewards", ref: "main" };

	it("takes a plain path inside the repository", () => {
		expect(GithubRepositoryFileSchema.safeParse({ ...file, path: "src/index.ts" }).success).toBe(true);
	});

	it.each(["../secrets.env", "src/./index.ts", "src//index.ts"])("refuses %s, which is not a plain file path", (path: string) => {
		expect(GithubRepositoryFileSchema.safeParse({ ...file, path }).success).toBe(false);
	});
});

describe("SubmitGithubPullRequestReviewSchema", () => {
	it("approves without a summary, but needs one to comment or request changes", () => {
		expect(SubmitGithubPullRequestReviewSchema.safeParse({ event: "approve" }).success).toBe(true);
		expect(SubmitGithubPullRequestReviewSchema.safeParse({ event: "comment", body: "Looks close." }).success).toBe(true);
		expect(SubmitGithubPullRequestReviewSchema.safeParse({ event: "requestChanges", body: "   " }).error?.issues.map((issue) => issue.message)).toStrictEqual([
			"Write a summary to comment or request changes",
		]);
	});
});
