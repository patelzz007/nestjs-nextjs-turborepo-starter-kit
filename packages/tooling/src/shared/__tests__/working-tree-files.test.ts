import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { workingTreeFiles } from "../working-tree-files.ts";

/** Node's default `maxBuffer` for `execFileSync`. */
const NODE_DEFAULT_MAX_BUFFER_BYTES = 1024 * 1024;
/** A long (but legal on every file system) name, so few files make a big listing. */
const LONG_FILE_NAME_LENGTH = 240;
/** Files past the 1 MiB mark, so the listing is clearly over it. */
const EXTRA_FILES = 100;
/** `kept.ts` and `moved.ts`, added in `beforeEach`. */
const TRACKED_TS_FILES = 2;

let repo = "";

function git(...args: readonly string[]): void {
	execFileSync("git", args, { cwd: repo, stdio: "ignore" });
}

beforeEach(() => {
	repo = mkdtempSync(path.join(tmpdir(), "working-tree-files-"));
	git("init", "-q");
	writeFileSync(path.join(repo, ".gitignore"), "ignored.ts\n");
	writeFileSync(path.join(repo, "kept.ts"), "");
	writeFileSync(path.join(repo, "moved.ts"), "");
	git("add", ".");
});

afterEach(() => {
	rmSync(repo, { recursive: true, force: true });
});

describe("workingTreeFiles", () => {
	it("lists tracked and new files, but not ignored ones", () => {
		writeFileSync(path.join(repo, "new.ts"), "");
		writeFileSync(path.join(repo, "ignored.ts"), "");
		expect(workingTreeFiles(repo, ["*.ts"]).sort()).toStrictEqual(["kept.ts", "moved.ts", "new.ts"]);
	});

	it("lists more than Node's default 1 MiB of paths (the guards failed with ENOBUFS once the repository grew past it)", () => {
		const longName = "n".repeat(LONG_FILE_NAME_LENGTH);
		const count = Math.ceil(NODE_DEFAULT_MAX_BUFFER_BYTES / LONG_FILE_NAME_LENGTH) + EXTRA_FILES;
		for (const index of Array.from({ length: count }, (_value, position: number): number => position)) {
			writeFileSync(path.join(repo, `${longName}${String(index)}.ts`), "");
		}

		expect(workingTreeFiles(repo, ["*.ts"])).toHaveLength(count + TRACKED_TS_FILES);
	});

	it("leaves out a tracked file deleted from disk before the deletion is staged", () => {
		rmSync(path.join(repo, "moved.ts"));
		expect(workingTreeFiles(repo, ["*.ts"])).toStrictEqual(["kept.ts"]);
	});
});
