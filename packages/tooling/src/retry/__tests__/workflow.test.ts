// The retry tool is for installation steps only: a test that fails needs fixing, and retrying it would hide the
// failure. Every use in a workflow or an action must wrap an install; a test, a build, a lint or a check never is.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../..");
const RETRY_CLI = "node packages/tooling/src/retry/cli.ts";

/** The commands the retry tool may wrap: installs that download, and nothing else. */
const INSTALL_COMMAND = /^(?:pnpm install|go install|pnpm exec playwright install)(?: |$)/u;

/** Every workflow and action file, relative to the repository. */
function workflowFiles(): string[] {
	const workflows = readdirSync(path.join(REPO_ROOT, ".github/workflows")).map((file) => path.join(".github/workflows", file));
	const actions = readdirSync(path.join(REPO_ROOT, ".github/actions")).map((action) => path.join(".github/actions", action, "action.yml"));
	return [...workflows, ...actions];
}

/** Each use of the retry tool: its file, and the command it wraps (what follows its `--`). */
const uses = workflowFiles().flatMap((file) =>
	readFileSync(path.join(REPO_ROOT, file), "utf8")
		.split("\n")
		.filter((line) => line.includes(RETRY_CLI))
		.map((line) => ({ file, wrapped: line.slice(line.indexOf(" -- ") + " -- ".length).trim() })),
);

describe("the retry tool in CI", () => {
	it("wraps installs only, never a test, build or check", () => {
		expect(uses.filter(({ wrapped }) => !INSTALL_COMMAND.test(wrapped))).toStrictEqual([]);
	});

	it("retries the installs every job shares: dependencies, golangci-lint and Chromium", () => {
		expect(uses.map(({ wrapped }) => wrapped)).toStrictEqual(
			expect.arrayContaining([
				"pnpm install --frozen-lockfile",
				"go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.15.0",
				"pnpm exec playwright install --with-deps chromium",
			]),
		);
	});
});
