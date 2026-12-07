import { describe, expect, it } from "vitest";

import { NotFoundError } from "@kit/core";
import { GithubResponseError, GithubUnavailableError, repositoryTarget } from "../../../application/errors/github.errors";
import { githubResponseCacheDependencies } from "../github-response-cache.dependencies";

const REPOSITORY = { owner: "octo-org", repository: "hello-world" };
const NOW = 1_800_000_000_000;

describe("githubResponseCacheDependencies", () => {
	const clock = { nowEpochMs: (): number => NOW };
	const log = { warn: (): void => undefined };
	const dependencies = githubResponseCacheDependencies(clock, log);

	it("hands the cache this API's own clock and log", () => {
		expect(dependencies.clock).toBe(clock);
		expect(dependencies.log).toBe(log);
	});

	it.each([
		["GitHub unreachable or rate-limiting", new GithubUnavailableError("rate-limited")],
		["GitHub answering badly", new GithubResponseError("unexpected-status", repositoryTarget(REPOSITORY), "HTTP 500")],
	])("lets a stale answer stand in while %s", (situation: string, error: Error) => {
		expect(dependencies.isTransientFailure(error), situation).toBe(true);
	});

	it("never lets a stale answer hide a failure about the repository itself", () => {
		expect(dependencies.isTransientFailure(new NotFoundError())).toBe(false);
	});
});
