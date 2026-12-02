import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The composition the entry script runs: its real behaviour has its own specs (it needs a database). */
const mocks = vi.hoisted(() => ({
	run: vi.fn<(argv: readonly string[], streams: object, log: (line: string) => void) => Promise<number>>(),
}));

vi.mock("../../../superadmin-bootstrap.composition", () => ({ runSuperAdminBootstrap: mocks.run }));

/** `EXIT_UNEXPECTED_FAILURE` in the entry script (sysexits EX_SOFTWARE). */
const EXIT_UNEXPECTED_FAILURE = 70;
/** What the composition answers for a run it refused (any non-zero code it chose). */
const EXIT_REFUSED = 3;

/** Runs the entry script once, as `tsx` would (it does its work on import), and answers the exit code it set. */
async function runEntryScript(): Promise<number | string | null | undefined> {
	vi.resetModules();
	await import("../superadmin-bootstrap.cli");
	return process.exitCode;
}

describe("superadmin-bootstrap entry script", () => {
	let exitCodeBefore: typeof process.exitCode;

	beforeEach(() => {
		exitCodeBefore = process.exitCode;
		mocks.run.mockReset();
	});

	afterEach(() => {
		process.exitCode = exitCodeBefore;
		vi.restoreAllMocks();
	});

	it("runs the bootstrap with the command line and the process streams, exits with its code, and logs each line it prints", async () => {
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mocks.run.mockImplementation(async (_argv: readonly string[], _streams: object, print: (line: string) => void): Promise<number> => {
			print("Created the first SuperAdmin.");
			return Promise.resolve(EXIT_REFUSED);
		});

		await expect(runEntryScript()).resolves.toBe(EXIT_REFUSED);
		expect(mocks.run).toHaveBeenCalledWith(process.argv.slice(2), { stdin: process.stdin, stderr: process.stderr }, expect.any(Function));
		expect(log).toHaveBeenCalledWith("Created the first SuperAdmin.");
	});

	it("reports an unexpected failure (never its stack) and exits 70, having changed nothing", async () => {
		const error = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
		mocks.run.mockRejectedValue(new Error("connect ECONNREFUSED"));

		await expect(runEntryScript()).resolves.toBe(EXIT_UNEXPECTED_FAILURE);
		expect(error).toHaveBeenCalledWith("The bootstrap failed and changed nothing: connect ECONNREFUSED");
	});
});
