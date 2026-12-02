import { describe, expect, it } from "vitest";

import { isChangeTo } from "../github-live-updates";

const PULL_REQUEST = { owner: "Acme", repository: "Rewards", number: 42 };

describe("isChangeTo", () => {
	it("matches a change to the same pull request, names compared without case", () => {
		expect(isChangeTo({ owner: "acme", repository: "rewards", number: 42 }, PULL_REQUEST)).toBe(true);
	});

	it("matches a change that does not say which pull request, in the same repository", () => {
		expect(isChangeTo({ owner: "acme", repository: "rewards", number: null }, PULL_REQUEST)).toBe(true);
	});

	it("ignores another pull request, repository or owner", () => {
		expect(isChangeTo({ owner: "acme", repository: "rewards", number: 7 }, PULL_REQUEST)).toBe(false);
		expect(isChangeTo({ owner: "acme", repository: "billing", number: 42 }, PULL_REQUEST)).toBe(false);
		expect(isChangeTo({ owner: "globex", repository: "rewards", number: 42 }, PULL_REQUEST)).toBe(false);
	});
});
