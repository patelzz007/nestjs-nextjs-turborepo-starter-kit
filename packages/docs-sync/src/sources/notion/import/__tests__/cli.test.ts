import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const execute = vi.hoisted(() => vi.fn<(argv: readonly string[]) => Promise<void>>());
const live = vi.hoisted(() => vi.fn<(repoRoot: string) => string>());
const built = vi.hoisted((): string[] => []);
vi.mock("../import-command.ts", () => ({
	liveImportCommandDependencies: live,
	ImportCommand: class {
		public readonly execute = execute;

		public constructor(dependencies: string) {
			built.push(dependencies);
		}
	},
}));

describe("docs import entry", () => {
	const originalArgv = process.argv;

	afterEach(() => {
		process.argv = originalArgv;
	});

	it("runs the command over the repository root's live dependencies with the given arguments", async () => {
		live.mockReturnValue("live dependencies");
		execute.mockResolvedValue();
		process.argv = ["node", "cli.ts", "import", "--fresh"];
		vi.resetModules();

		await import("../cli.ts");

		expect(live).toHaveBeenCalledWith(path.resolve(import.meta.dirname, "../../../../../../.."));
		expect(built).toStrictEqual(["live dependencies"]);
		expect(execute).toHaveBeenCalledWith(["import", "--fresh"]);
	});
});
