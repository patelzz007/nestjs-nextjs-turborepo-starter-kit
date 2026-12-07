import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const execute = vi.hoisted(() => vi.fn<(argv: readonly string[]) => Promise<number>>());
const live = vi.hoisted(() => vi.fn<(repoRoot: string) => string>());
const built = vi.hoisted((): string[] => []);
vi.mock("../sync-command.ts", () => ({
	liveSyncCommandDependencies: live,
	SyncCommand: class {
		public readonly execute = execute;

		public constructor(dependencies: string) {
			built.push(dependencies);
		}
	},
}));

describe("docs:sync entry", () => {
	const originalArgv = process.argv;

	afterEach(() => {
		process.argv = originalArgv;
		process.exitCode = undefined;
	});

	it("runs the command over the repository root's live dependencies and ends with its exit code", async () => {
		live.mockReturnValue("live dependencies");
		execute.mockResolvedValue(3);
		process.argv = ["node", "cli.ts", "report", "--commit", "abc"];
		vi.resetModules();

		await import("../cli.ts");

		expect(live).toHaveBeenCalledWith(path.resolve(import.meta.dirname, "../../../.."));
		expect(built).toStrictEqual(["live dependencies"]);
		expect(execute).toHaveBeenCalledWith(["report", "--commit", "abc"]);
		expect(process.exitCode).toBe(3);
	});
});
