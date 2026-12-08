import { describe, expect, it } from "vitest";

import {
	DIAGNOSTIC_COMMANDS,
	diagnosticFileContent,
	KERNEL_LOG_FILE,
	logLines,
	MAX_OOM_ANNOTATIONS,
	MEMORY_FILE,
	oomKillLines,
	recordDiagnostics,
	type CommandOutcome,
	type DiagnosticCommand,
} from "../ci-diagnostics.ts";

/** A kernel log as a runner's `dmesg --ctime` prints one after an out-of-memory kill. */
const KERNEL_LOG_WITH_OOM = [
	"[Mon Dec  8 10:26:01 2026] eth0: link up",
	"[Mon Dec  8 10:26:05 2026] node invoked oom-killer: gfp_mask=0x140cca(GFP_HIGHUSER_MOVABLE|__GFP_COMP), order=0, oom_score_adj=0",
	"[Mon Dec  8 10:26:05 2026] oom-kill:constraint=CONSTRAINT_NONE,nodemask=(null),task=node,pid=4182,uid=1001",
	"[Mon Dec  8 10:26:05 2026] Out of memory: Killed process 4182 (node) total-vm:9437184kB, anon-rss:6291456kB",
	"[Mon Dec  8 10:26:06 2026] docker0: port 1(veth1) entered disabled state",
].join("\n");

const ECHO: DiagnosticCommand = { file: "echo.txt", command: "echo", args: ["hi"] };

describe("oomKillLines", () => {
	it("finds the OOM killer's lines, the cgroup's and the kill summary, and nothing else", () => {
		expect(oomKillLines(KERNEL_LOG_WITH_OOM)).toStrictEqual([
			"[Mon Dec  8 10:26:05 2026] node invoked oom-killer: gfp_mask=0x140cca(GFP_HIGHUSER_MOVABLE|__GFP_COMP), order=0, oom_score_adj=0",
			"[Mon Dec  8 10:26:05 2026] oom-kill:constraint=CONSTRAINT_NONE,nodemask=(null),task=node,pid=4182,uid=1001",
			"[Mon Dec  8 10:26:05 2026] Out of memory: Killed process 4182 (node) total-vm:9437184kB, anon-rss:6291456kB",
		]);
	});

	it("finds none in a kernel log without a kill, or in no log", () => {
		expect(oomKillLines("[Mon Dec  8 10:26:01 2026] eth0: link up\n")).toStrictEqual([]);
		expect(oomKillLines("")).toStrictEqual([]);
	});
});

describe("diagnosticFileContent", () => {
	it("keeps the command and its output", () => {
		expect(diagnosticFileContent(ECHO, { status: 0, stdout: "hi\n", stderr: "" })).toBe("$ echo hi\nhi\n");
	});

	it("adds the exit status and error output of a command that failed", () => {
		expect(diagnosticFileContent(ECHO, { status: 1, stdout: "", stderr: "sudo: a password is required\n" })).toBe(
			"$ echo hi\n\n[exit status 1]\nsudo: a password is required\n",
		);
	});

	it("says why a command could not run", () => {
		expect(diagnosticFileContent(ECHO, { status: null, stdout: "", stderr: "", runError: "spawnSync echo ENOENT" })).toBe(
			"$ echo hi\n\n[could not run: spawnSync echo ENOENT]\n",
		);
	});
});

describe("recordDiagnostics", () => {
	it("records every command in its own file, and finds the kills in the kernel log", () => {
		const written = new Map<string, string>();
		const outputs = new Map<string, CommandOutcome>([
			[MEMORY_FILE, { status: 0, stdout: "Mem: 15990 15800 190\n", stderr: "" }],
			[KERNEL_LOG_FILE, { status: 0, stdout: KERNEL_LOG_WITH_OOM, stderr: "" }],
		]);

		const record = recordDiagnostics({
			run: (command: DiagnosticCommand): CommandOutcome => outputs.get(command.file) ?? { status: 0, stdout: `${command.command}\n`, stderr: "" },
			write: (file: string, content: string): void => {
				written.set(file, content);
			},
		});

		expect(record.files).toStrictEqual(DIAGNOSTIC_COMMANDS.map(({ file }) => file));
		expect([...written.keys()]).toStrictEqual(record.files);
		expect(written.get("processes.txt")).toBe("$ ps -eo pid,ppid,rss,vsz,etime,args --sort=-rss\nps\n");
		expect(record.memory).toBe("Mem: 15990 15800 190\n");
		expect(record.oomKills).toHaveLength(3);
	});

	it("records what it was asked to, with no memory or kernel log when those were not asked for", () => {
		const record = recordDiagnostics({ run: (): CommandOutcome => ({ status: 0, stdout: "hi\n", stderr: "" }), write: (): void => undefined }, [ECHO]);

		expect(record).toStrictEqual({ files: ["echo.txt"], memory: "", oomKills: [] });
	});
});

describe("logLines", () => {
	it("says the kernel killed nothing, then shows the memory and where everything is", () => {
		expect(logLines({ files: ["memory.txt", "kernel-log.txt"], memory: "Mem: 15990 2000 13990\n", oomKills: [] }, ".artifacts/ci/diagnostics")).toStrictEqual([
			"::notice title=No out-of-memory kill::The kernel log holds no out-of-memory kill for this job.",
			"Memory at the end of the job (MiB):",
			"Mem: 15990 2000 13990",
			"Recorded in .artifacts/ci/diagnostics: memory.txt, kernel-log.txt",
		]);
	});

	it("turns each kill into an error annotation, at most a handful", () => {
		const kills = Array.from({ length: MAX_OOM_ANNOTATIONS + 2 }, (_: undefined, index: number) => ` Out of memory: Killed process ${String(index)} (node) `);

		const lines = logLines({ files: [], memory: "", oomKills: kills }, "out");

		expect(lines.filter((line) => line.startsWith("::error"))).toHaveLength(MAX_OOM_ANNOTATIONS);
		expect(lines.at(0)).toBe("::error title=Kernel out-of-memory kill::Out of memory: Killed process 0 (node)");
	});
});
