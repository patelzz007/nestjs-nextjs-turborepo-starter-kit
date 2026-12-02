import type { SpawnSyncReturns } from "node:child_process";

import { vi } from "vitest";

/** What `spawnSync` with `encoding: "utf8"` returns for a finished child. */
export function spawnResult(status: number | null, stdout = "", stderr = ""): SpawnSyncReturns<string> {
	return { pid: 1, output: [null, stdout, stderr], stdout, stderr, status, signal: null };
}

/**
 * Runs a command-line entry file the way `node <file>` does: its module is evaluated afresh with the given
 * arguments, and what it writes and how it ends are recorded. `process.exit` is turned into a thrown
 * `CliExit`, so the file stops where the real process would, and the test process keeps running.
 */

/** What `process.exit` was called with. */
export class CliExit extends Error {
	public readonly code: number | string | null | undefined;

	public constructor(code: number | string | null | undefined) {
		super(`process.exit(${String(code)})`);
		this.name = "CliExit";
		this.code = code;
	}
}

export interface CliRun {
	readonly stdout: string;
	readonly stderr: string;
	/** `process.exit`'s code when the file called it, otherwise the `process.exitCode` it left. */
	readonly exitCode: number | string | null | undefined;
}

/** Macrotask turns to wait for an async `main()` whose dependencies all answer at once. */
const SETTLE_TURNS = 20;

async function settle(): Promise<void> {
	for (let turn = 0; turn < SETTLE_TURNS; turn += 1) {
		await new Promise<void>((resolve) => {
			setImmediate(resolve);
		});
	}
}

function textOf(chunk: string | Uint8Array): string {
	return Buffer.from(chunk).toString("utf8");
}

export interface CliRunOptions {
	/**
	 * Whether `process.exit` stops the file by throwing (the default). An exit from an event handler, after the
	 * module finished loading, has to return instead: a throw there would escape to the emitter.
	 */
	readonly exitThrows?: boolean;
	/** Waits, beyond the usual settling, until this holds of the run so far: for a file that works over real I/O. */
	readonly until?: (run: CliRun) => boolean;
}

export async function runCli(load: () => Promise<object>, argv: readonly string[] = [], options: CliRunOptions = {}): Promise<CliRun> {
	const { exitThrows = true, until } = options;
	const originalArgv = process.argv;
	const exits: (number | string | null | undefined)[] = [];
	let stdout = "";
	let stderr = "";
	process.argv = ["node", "cli.ts", ...argv];
	process.exitCode = undefined;
	const out = vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array): boolean => {
		stdout += textOf(chunk);
		return true;
	});
	const err = vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array): boolean => {
		stderr += textOf(chunk);
		return true;
	});
	const originalExit = Object.getOwnPropertyDescriptor(process, "exit") ?? {};
	// Defined rather than spied: an exit that returns cannot be typed as Node's `never`-returning `process.exit`.
	Object.defineProperty(process, "exit", {
		configurable: true,
		writable: true,
		value: (code?: number | string | null): void => {
			exits.push(code);
			if (exitThrows) {
				throw new CliExit(code);
			}
		},
	});
	try {
		vi.resetModules();
		await load().catch((error: unknown) => {
			if (!(error instanceof CliExit)) {
				throw error;
			}
		});
		const snapshot = (): CliRun => {
			const [firstExit] = exits;
			return { stdout, stderr, exitCode: exits.length > 0 ? firstExit : process.exitCode };
		};
		await settle();
		if (until !== undefined) {
			await vi.waitFor(() => {
				if (!until(snapshot())) {
					throw new Error("the command has not finished yet");
				}
			});
		}
		return snapshot();
	} finally {
		process.argv = originalArgv;
		process.exitCode = undefined;
		out.mockRestore();
		err.mockRestore();
		Object.defineProperty(process, "exit", originalExit);
	}
}
