#!/usr/bin/env node
/**
 * Records a failed or cancelled CI job's memory, processes, disks, container memory and kernel log into a folder,
 * and prints any kernel out-of-memory kill as an error annotation (.github/actions/ci-diagnostics).
 *
 *   node packages/tooling/src/ci-diagnostics/cli.ts --out .artifacts/ci/diagnostics
 *
 * It runs after the job already failed, so trouble while recording is a warning, never a second failure. Node's
 * built-in modules only: it must run when the job failed before `pnpm install`.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { logLines, recordDiagnostics, type CommandOutcome, type DiagnosticCommand } from "./ci-diagnostics.ts";

/** Room for a long kernel log or process list (spawnSync's default, 1 MiB, would cut them off). */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

function outDirOf(argv: readonly string[]): string | undefined {
	const index = argv.indexOf("--out");
	const value = index === -1 ? undefined : argv.at(index + 1);
	return value === undefined || value.startsWith("--") ? undefined : value;
}

function run(command: DiagnosticCommand): CommandOutcome {
	const result = spawnSync(command.command, [...command.args], { encoding: "utf8", maxBuffer: MAX_OUTPUT_BYTES });
	if (result.error !== undefined) {
		// It could not start (not installed: ENOENT) or was cut off: its output is not to be read then (undefined when it
		// never started, whatever the types say), so the error is what is recorded.
		return { status: result.status, stdout: "", stderr: "", runError: result.error.message };
	}
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const outDir = outDirOf(process.argv.slice(2));
if (outDir === undefined) {
	process.stderr.write("ci-diagnostics: pass --out <folder>\n");
	process.exitCode = 1;
} else {
	try {
		mkdirSync(outDir, { recursive: true });
		const record = recordDiagnostics({
			run,
			write: (file: string, content: string): void => {
				writeFileSync(path.join(outDir, file), content);
			},
		});
		process.stdout.write(`${logLines(record, outDir).join("\n")}\n`);
	} catch (error: unknown) {
		process.stdout.write(`::warning title=CI diagnostics incomplete::${String(error)}\n`);
	}
}
