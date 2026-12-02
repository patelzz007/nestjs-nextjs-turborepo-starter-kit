import { describe, expect, it } from "vitest";

import { contentTarget, describeTarget, GITHUB_LINKED_ACCOUNT_TARGET, GITHUB_SEARCH_TARGET } from "../errors/github.errors";

describe("describeTarget", () => {
	it("names a content node by its id", () => {
		expect(describeTarget(contentTarget("PR_kwDOA"))).toBe("node PR_kwDOA");
	});

	it("names a linked account without naming whose", () => {
		expect(describeTarget(GITHUB_LINKED_ACCOUNT_TARGET)).toBe("a linked account");
	});

	it("names a pull-request search", () => {
		expect(describeTarget(GITHUB_SEARCH_TARGET)).toBe("a pull-request search");
	});
});
