// src/run-in-workspace/cli.ts: run a workspace's binary from its folder.

import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import path from "node:path";

/** The exit code of a run that could not start, or was given no binary. */
export const FAILED_TO_RUN = 1;

/** The shell every run starts through, by absolute path: the run's own PATH must not decide whether it starts. */
const SHELL = "/bin/sh";

/** What `runInWorkspace` needs of `spawnSync`. */
export type SpawnRunner = (command: string, args: readonly string[], options: SpawnSyncOptions) => { readonly error?: Error | undefined; readonly status: number | null };

/**
 * The PATH a workspace's binary runs with, the way `pnpm run` builds it: the workspace's own `node_modules/.bin`
 * first, so its pinned oxlint/oxfmt win, then the caller's PATH, so system tools a workspace uses (Go's `gofmt`
 * and `golangci-lint`) are found too.
 * @param workspaceDir absolute
 * @param callerPath the caller's PATH; when unset, only the workspace's binaries are found
 */
export function workspacePath(workspaceDir: string, callerPath: string | undefined): string {
	const localBin = path.join(workspaceDir, "node_modules", ".bin");
	return callerPath === undefined ? localBin : `${localBin}${path.delimiter}${callerPath}`;
}

/**
 * Runs `<bin> …args` with the workspace folder as its working directory and `workspacePath` as its PATH (through
 * `sh`, so a shebang-less shim still starts) and returns its exit code. A binary found nowhere is the shell's
 * failure status, never a pass.
 * @param argv `[workspace, bin, ...args]`; `workspace` is relative to `repoRoot`
 * @param callerEnv the environment the binary inherits; its PATH is searched after the workspace's own binaries
 */
export function runInWorkspace(repoRoot: string, argv: readonly string[], spawn: SpawnRunner = spawnSync, callerEnv: NodeJS.ProcessEnv = process.env): number {
	const [workspace, bin, ...args] = argv;
	if (workspace === undefined || bin === undefined) {
		process.stderr.write("usage: src/run-in-workspace/cli.ts <workspace> <bin> [args…]\n");
		return FAILED_TO_RUN;
	}
	const cwd = path.resolve(repoRoot, workspace);
	const env = { ...callerEnv, PATH: workspacePath(cwd, callerEnv.PATH) };
	const result = spawn(SHELL, ["-c", 'exec "$0" "$@"', bin, ...args], { cwd, env, stdio: "inherit" });
	if (result.error !== undefined) {
		process.stderr.write(`could not run ${bin} in ${workspace}: ${result.error.message}\n`);
		return FAILED_TO_RUN;
	}
	return result.status ?? FAILED_TO_RUN;
}
