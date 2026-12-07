import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const rewriteImportsIn = vi.hoisted(() => vi.fn<(root: string, args: readonly string[]) => number>());
vi.mock("../run.ts", () => ({ rewriteImportsIn }));

describe("rewrite-imports cli", () => {
	it("rewrites from the repository root and ends with the run's exit code", async () => {
		rewriteImportsIn.mockReturnValue(2);

		const run = await runCli(() => import("../cli.ts"), ["--map", "a=b", "apps"]);

		expect(rewriteImportsIn).toHaveBeenCalledWith(path.resolve(import.meta.dirname, "../../../../.."), ["--map", "a=b", "apps"]);
		expect(run.exitCode).toBe(2);
	});
});
