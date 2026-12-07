import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const scaffoldPackageIn = vi.hoisted(() => vi.fn<(root: string, place: { scope: string; folder: string }, args: readonly string[]) => number>());
vi.mock("../run.ts", () => ({ scaffoldPackageIn }));

describe("scaffold-package cli", () => {
	it("scaffolds into the configured public packages folder and ends with the run's exit code", async () => {
		scaffoldPackageIn.mockReturnValue(1);

		const run = await runCli(() => import("../cli.ts"), ["cache", "--nestjs"]);

		expect(scaffoldPackageIn).toHaveBeenCalledWith(path.resolve(import.meta.dirname, "../../../../.."), { scope: "@kit/", folder: "packages" }, ["cache", "--nestjs"]);
		expect(run.exitCode).toBe(1);
	});
});
