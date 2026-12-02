import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const runTool = vi.hoisted(() => vi.fn<(root: string, args: readonly string[]) => number>());
vi.mock("../tools.ts", () => ({ runTool }));

describe("tools cli", () => {
	it("runs the named tool from the repository root and ends with its exit code", async () => {
		runTool.mockReturnValue(3);

		const run = await runCli(() => import("../cli.ts"), ["mobile:route-types", "--check"]);

		expect(runTool).toHaveBeenCalledWith(path.resolve(import.meta.dirname, "../../../../.."), ["mobile:route-types", "--check"]);
		expect(run.exitCode).toBe(3);
	});
});
