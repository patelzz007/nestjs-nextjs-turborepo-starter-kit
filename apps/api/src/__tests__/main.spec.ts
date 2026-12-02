import { EnvValidationError } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestApiConfig } from "../../e2e/support/test-api-env";
import type { ApiConfig } from "../config/api-config.schema";

/** The entry script's collaborators: the config loader and the boot (each has its own specs). */
const mocks = vi.hoisted(() => ({
	getApiConfig: vi.fn<() => ApiConfig>(),
	bootstrapApp: vi.fn<(config: ApiConfig) => Promise<void>>(),
}));

// The entry script loads `.env` into the process; a unit test never reads the developer's environment.
vi.mock("dotenv/config", () => ({}));
vi.mock(import("../config/api-config"), async (importOriginal) => ({ ...(await importOriginal()), getApiConfig: mocks.getApiConfig }));
vi.mock("../bootstrap/bootstrap-app", () => ({ bootstrapApp: mocks.bootstrapApp }));

/** `INVALID_CONFIGURATION_EXIT_CODE` in the entry script. */
const INVALID_CONFIGURATION_EXIT_CODE = 1;

/** Stands in for `process.exit`, which would end the test run: the exit is thrown instead, with its code. */
class ProcessExited extends Error {
	public constructor(public readonly code: string | number | null | undefined) {
		super(`process.exit(${String(code)})`);
	}
}

/**
 * Runs the entry script once, as Node would (it does its work on import). `prepare` gets the `@workspace/shared`
 * module the script itself will load (fresh after the reset), so an error built from it passes its `instanceof`.
 */
async function runEntryScript(prepare: (shared: typeof import("@workspace/shared")) => void = (): void => undefined): Promise<void> {
	vi.resetModules();
	prepare(await import("@workspace/shared"));
	await import("../main");
}

describe("main (API entry point)", () => {
	afterEach(() => {
		mocks.getApiConfig.mockReset();
		mocks.bootstrapApp.mockReset();
		vi.restoreAllMocks();
	});

	it("validates the environment once, then boots with that config", async () => {
		const config = createTestApiConfig();
		mocks.getApiConfig.mockReturnValue(config);
		mocks.bootstrapApp.mockResolvedValue();

		await runEntryScript();

		expect(mocks.bootstrapApp).toHaveBeenCalledWith(config);
	});

	it("prints every invalid variable (never a value) and exits before booting", async () => {
		const exitByThrowing: typeof process.exit = (code) => {
			throw new ProcessExited(code);
		};
		vi.spyOn(process, "exit").mockImplementation(exitByThrowing);
		const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
		const issues = [{ variable: "DATABASE_URL", problem: "is required" }];

		await expect(
			runEntryScript((shared): void => {
				mocks.getApiConfig.mockImplementation((): ApiConfig => {
					throw new shared.EnvValidationError("apps/api", issues);
				});
			}),
		).rejects.toEqual(new ProcessExited(INVALID_CONFIGURATION_EXIT_CODE));

		expect(stderr).toHaveBeenCalledWith(`${new EnvValidationError("apps/api", issues).message}\n`);
		expect(mocks.bootstrapApp).not.toHaveBeenCalled();
	});

	it("lets any other failure surface as it is", async () => {
		const failure = new Error("disk full");
		mocks.getApiConfig.mockImplementation((): ApiConfig => {
			throw failure;
		});

		await expect(runEntryScript()).rejects.toBe(failure);
	});
});
