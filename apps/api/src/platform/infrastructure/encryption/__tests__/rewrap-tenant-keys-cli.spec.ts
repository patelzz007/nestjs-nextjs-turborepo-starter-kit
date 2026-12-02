import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TenantKeyRewrapRuntime } from "../tenant-key-rewrap.command";

/** The exit code the mocked command finishes with, distinct from every real one. */
const MOCKED_EXIT_CODE = 7;

const command = vi.hoisted(() => {
	const runs: { readonly argv: readonly string[]; readonly compose: () => TenantKeyRewrapRuntime }[] = [];
	const composeFromEnvironment = (): TenantKeyRewrapRuntime => ({
		service: { rewrapToCurrentKek: () => Promise.reject(new Error("not run")) },
		close: () => Promise.resolve(),
	});
	return { runs, composeFromEnvironment };
});

vi.mock("../tenant-key-rewrap.command", () => ({
	composeTenantKeyRewrapFromEnvironment: command.composeFromEnvironment,
	runTenantKeyRewrap: (argv: readonly string[], log: (line: string) => void, compose: () => TenantKeyRewrapRuntime): Promise<number> => {
		command.runs.push({ argv, compose });
		log("re-wrapped");
		return Promise.resolve(MOCKED_EXIT_CODE);
	},
}));

afterEach(() => {
	process.exitCode = undefined;
	vi.restoreAllMocks();
});

describe("the db:rewrap-tenant-keys entry point", () => {
	it("runs the command on the process arguments over the environment's runtime, logs each line and exits with its code", async () => {
		const logged = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);

		await import("../rewrap-tenant-keys.cli");
		await vi.waitFor((): void => {
			expect(process.exitCode).toBe(MOCKED_EXIT_CODE);
		});

		const [run] = command.runs;
		expect(run?.argv).toStrictEqual(process.argv.slice(2));
		expect(run?.compose).toBe(command.composeFromEnvironment);
		expect(logged).toHaveBeenCalledWith("re-wrapped");
	});
});
