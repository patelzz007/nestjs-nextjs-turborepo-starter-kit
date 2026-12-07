// The repository files a guard should check: tracked or new (untracked, not
// ignored), and present on disk. `git ls-files --cached` alone still lists a
// file that was moved or deleted but whose removal is not staged yet, so a
// guard would flag (or fail to read) a file that no longer exists; lint and
// the tests run on the working tree, and so do the guards.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * The most `git ls-files` may print. Node's default (1 MiB) is a few months of growth for this repository — its
 * file list passed 1.05 MiB on 2026-12-06 and every guard failed with `ENOBUFS` — so the bound is set far above any
 * repository this tool is meant for, while still failing loudly on a runaway output.
 */
export const GIT_LS_FILES_MAX_BUFFER_BYTES = 256 * 1024 * 1024;

/**
 * Repo-relative paths under `pathspecs` that exist in the working tree.
 *
 * **How to use:** `workingTreeFiles(repoRoot, ["*.ts", "*.tsx"])`.
 * **Where to use:** every repository guard that scans the working tree.
 * **Design:** SRP — one listing rule (tracked or new, not ignored, present on disk) shared by every guard (DRY).
 */
export function workingTreeFiles(repoRoot: string, pathspecs: readonly string[]): string[] {
	return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...pathspecs], {
		cwd: repoRoot,
		encoding: "utf8",
		maxBuffer: GIT_LS_FILES_MAX_BUFFER_BYTES,
	})
		.split("\n")
		.filter((file) => file.length > 0 && existsSync(path.join(repoRoot, file)));
}
