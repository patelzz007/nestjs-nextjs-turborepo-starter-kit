import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const runInWorkspace = vi.hoisted(() => vi.fn<(root: string, args: readonly string[]) => number>());
vi.mock("../run-in-workspace.ts", () => ({ runInWorkspace }));

describe("run-in-workspace cli", () => {
	it("runs the workspace's binary from the repository root and ends with its exit code", async () => {
		runInWorkspace.mockReturnValue(2);

		const run = await runCli(() => import("../cli.ts"), ["apps/web", "oxlint", "a.ts"]);

		expect(runInWorkspace).toHaveBeenCalledWith(path.resolve(import.meta.dirname, "../../../../.."), ["apps/web", "oxlint", "a.ts"]);
		expect(run.exitCode).toBe(2);
	});
});
