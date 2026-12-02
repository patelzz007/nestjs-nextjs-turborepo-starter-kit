import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { GITHUB_REST_API_VERSION } from "../github.constants";
import {
	contentTarget,
	GITHUB_ACCOUNT_TARGET,
	GITHUB_LINKED_ACCOUNT_TARGET,
	GITHUB_SEARCH_TARGET,
	GithubContentNotFoundError,
	GithubLinkedTokenRejectedError,
	GithubPullRequestNotFoundError,
	GithubRepositoryFileNotFoundError,
	GithubResponseError,
	GithubWriteRejectedError,
	pullRequestTarget,
	repositoryFileTarget,
	type GithubReadTarget,
} from "../../../application/errors/github.errors";
import { GithubHttpTransport, GLOBAL_GITHUB_FETCH, type GithubCredential, type GithubFetch } from "../github-http.transport";
import { GraphqlErrorsWireSchema } from "../github.wire-schemas";

const URL = "https://api.github.com/repos/octo-org/hello-world/pulls/42";
const PULL_REQUEST = { owner: "octo-org", repository: "hello-world", number: 42 };
const LINKED: GithubCredential = { source: "linked", token: "github_pat_linked" };
const SERVER: GithubCredential = { source: "server", token: "github_pat_server" };

function transport(fetchGithub: GithubFetch): GithubHttpTransport {
	return new GithubHttpTransport(createTestTypedConfig({}), fetchGithub);
}

function answering(status: number): ReturnType<typeof vi.fn<GithubFetch>> {
	return vi.fn<GithubFetch>(() => Promise.resolve(new Response("{}", { status })));
}

describe("GithubHttpTransport", () => {
	beforeEach(() => {
		vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
		vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("sends the credential it is given, with GitHub's API version", async () => {
		const fetchGithub = answering(200);

		await transport(fetchGithub).send(LINKED, URL, { method: "GET" }, pullRequestTarget(PULL_REQUEST));

		const [[, init] = ["", {}]] = fetchGithub.mock.calls;
		expect(init.headers).toMatchObject({ Authorization: "Bearer github_pat_linked", "X-GitHub-Api-Version": GITHUB_REST_API_VERSION });
	});

	it("tells its owner to link a new token when GitHub refuses a linked one", async () => {
		await expect(transport(answering(401)).send(LINKED, URL, { method: "GET" }, pullRequestTarget(PULL_REQUEST))).rejects.toBeInstanceOf(GithubLinkedTokenRejectedError);
	});

	it("treats GitHub refusing the server's own token as a broken integration (502), as before", async () => {
		const failure = transport(answering(401)).send(SERVER, URL, { method: "GET" }, pullRequestTarget(PULL_REQUEST));

		await expect(failure).rejects.toBeInstanceOf(GithubResponseError);
	});

	it("answers 404 for a pull request or a comment the token cannot see", async () => {
		await expect(transport(answering(404)).send(LINKED, URL, { method: "GET" }, pullRequestTarget(PULL_REQUEST))).rejects.toBeInstanceOf(GithubPullRequestNotFoundError);
		await expect(transport(answering(404)).send(LINKED, URL, { method: "GET" }, contentTarget("IC_abc"))).rejects.toBeInstanceOf(GithubContentNotFoundError);
	});

	it("treats a GraphQL NOT_FOUND on a pull request as a 404", async () => {
		const fetchGithub = vi.fn<GithubFetch>(() =>
			Promise.resolve(new Response(JSON.stringify({ data: null, errors: [{ type: "NOT_FOUND", message: "nope" }] }), { status: 200 })),
		);
		const schema = z.object({ errors: GraphqlErrorsWireSchema.optional() });

		await expect(transport(fetchGithub).graphql(LINKED, schema, "query { viewer { login } }", pullRequestTarget(PULL_REQUEST), {})).rejects.toBeInstanceOf(
			GithubPullRequestNotFoundError,
		);
	});

	it("answers 404 for a repository file the token cannot see", async () => {
		const file = repositoryFileTarget({ owner: "octo-org", repository: "hello-world", ref: "main", path: "docs/a.png" });

		await expect(transport(answering(404)).send(LINKED, URL, { method: "GET" }, file)).rejects.toBeInstanceOf(GithubRepositoryFileNotFoundError);
	});

	it("is unavailable when the request cannot be sent at all", async () => {
		const refused = vi.fn<GithubFetch>(() => Promise.reject(new TypeError("fetch failed")));

		await expect(transport(refused).send(LINKED, URL, { method: "GET" }, pullRequestTarget(PULL_REQUEST))).rejects.toMatchObject({ reason: "unreachable" });
	});

	it("says what GitHub answered when a body is not JSON", async () => {
		const response = new Response("<html>", { status: 200 });

		await expect(transport(answering(200)).parseBody(response, z.object({}), pullRequestTarget(PULL_REQUEST))).rejects.toBeInstanceOf(GithubResponseError);
	});
});

describe("GithubHttpTransport's write refusals", () => {
	beforeEach(() => {
		vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	function refusing(status: number, body: string): GithubFetch {
		return (): Promise<Response> => Promise.resolve(new Response(body, { status }));
	}

	/** A write GitHub answers with `status` and `body`. */
	function writeAnswered(status: number, body: string, target: GithubReadTarget = pullRequestTarget(PULL_REQUEST)): Promise<Response> {
		return transport(refusing(status, body)).post(LINKED, URL, {}, target, "Pull requests");
	}

	it("gives GitHub's own reasons for a refused write, joined, or its message, or the status when it says nothing readable", async () => {
		const reasons = JSON.stringify({ message: "Validation Failed", errors: ["Review cannot be empty", { message: "Body is too long" }] });

		await expect(writeAnswered(422, reasons)).rejects.toBeInstanceOf(GithubWriteRejectedError);
		await expect(writeAnswered(422, reasons)).rejects.toMatchObject({ message: "GitHub refused this: Review cannot be empty Body is too long" });
		await expect(writeAnswered(422, JSON.stringify({ message: "Can not approve your own pull request" }))).rejects.toMatchObject({
			message: "GitHub refused this: Can not approve your own pull request",
		});
		await expect(writeAnswered(422, "{}")).rejects.toMatchObject({ message: "GitHub refused this: HTTP 422" });
		await expect(writeAnswered(422, JSON.stringify({ message: 5 }))).rejects.toMatchObject({ message: "GitHub refused this: HTTP 422" });
		await expect(writeAnswered(422, "<html>")).rejects.toMatchObject({ message: "GitHub refused this: HTTP 422" });
	});

	it("names the repository a forbidden write was aimed at, or 'this repository' when the target has none", async () => {
		const missingAccess = (repository: string): string =>
			`Your GitHub token can't write to ${repository}. Give it "Pull requests: Read and write" access to that repository on GitHub, then try again.`;

		await expect(writeAnswered(403, "{}")).rejects.toMatchObject({ message: missingAccess("octo-org/hello-world") });
		for (const target of [contentTarget("IC_abc"), GITHUB_ACCOUNT_TARGET, GITHUB_LINKED_ACCOUNT_TARGET, GITHUB_SEARCH_TARGET]) {
			await expect(writeAnswered(403, "{}", target)).rejects.toMatchObject({ message: missingAccess("this repository") });
		}
	});
});

describe("GLOBAL_GITHUB_FETCH", () => {
	it("is the runtime's own fetch", async () => {
		const response = await GLOBAL_GITHUB_FETCH("data:text/plain,hello", {});

		await expect(response.text()).resolves.toBe("hello");
	});
});
