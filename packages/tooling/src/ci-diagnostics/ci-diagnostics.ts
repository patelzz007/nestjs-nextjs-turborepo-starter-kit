/**
 * What a failed or cancelled CI job records for its post-mortem (.github/actions/ci-diagnostics): the runner's
 * memory, its processes by memory, its disks, the service containers' memory and the kernel log, and which
 * processes the kernel killed for memory. A CI runner is a fresh machine per job, so its kernel log holds this
 * job only. Node's built-in modules only (no zod, nothing installed): it must run when `pnpm install` failed.
 */

/** One command whose output is kept, and the file it is kept in. */
export interface DiagnosticCommand {
	readonly file: string;
	readonly command: string;
	readonly args: readonly string[];
}

/** The kernel log's file: the one searched for out-of-memory kills. */
export const KERNEL_LOG_FILE = "kernel-log.txt";

/** The memory summary's file: also printed in the job's log, where it is read first. */
export const MEMORY_FILE = "memory.txt";

/**
 * What is recorded, in this order. `sudo -n` never waits for a password: a runner's sudo needs none, and where
 * one is needed the command fails at once and its failure is recorded instead. The kernel log needs root on a
 * runner (kernel.dmesg_restrict).
 */
export const DIAGNOSTIC_COMMANDS: readonly DiagnosticCommand[] = [
	{ file: MEMORY_FILE, command: "free", args: ["--mebi"] },
	{ file: "meminfo.txt", command: "cat", args: ["/proc/meminfo"] },
	{ file: "processes.txt", command: "ps", args: ["-eo", "pid,ppid,rss,vsz,etime,args", "--sort=-rss"] },
	{ file: "disk.txt", command: "df", args: ["--human-readable"] },
	{ file: "containers.txt", command: "docker", args: ["stats", "--no-stream", "--format", "table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}"] },
	{ file: KERNEL_LOG_FILE, command: "sudo", args: ["-n", "dmesg", "--ctime"] },
];

/** How one command ended: its exit status (null when a signal ended it, or it could not start) and its output. */
export interface CommandOutcome {
	readonly status: number | null;
	readonly stdout: string;
	readonly stderr: string;
	/** Why it could not run (not installed, or its output too long to keep), when it could not. */
	readonly runError?: string;
}

/**
 * A kernel log line that reports an out-of-memory kill: the summary ("Out of memory: Killed process 4182
 * (node) …"), the OOM killer's own line ("… invoked oom-killer: …") and the cgroup's ("oom-kill:constraint=…").
 */
const OOM_KILL_LINE = /out of memory: killed process|invoked oom-killer|oom-kill:/iu;

/** The kernel log's lines that report an out-of-memory kill, in order. */
export function oomKillLines(kernelLog: string): string[] {
	return kernelLog.split("\n").filter((line: string): boolean => OOM_KILL_LINE.test(line));
}

/** How a command ended, when it did not succeed: why it could not run, or its exit status and error output. */
function failureNote(outcome: CommandOutcome): string {
	if (outcome.runError !== undefined) {
		return `\n[could not run: ${outcome.runError}]\n`;
	}
	if (outcome.status === 0) {
		return "";
	}
	return `\n[exit status ${String(outcome.status)}]\n${outcome.stderr}`;
}

/** What a command's file holds: the command, then its output, then how it ended when it did not succeed. */
export function diagnosticFileContent(command: DiagnosticCommand, outcome: CommandOutcome): string {
	return `$ ${[command.command, ...command.args].join(" ")}\n${outcome.stdout}${failureNote(outcome)}`;
}

/** What {@link recordDiagnostics} needs from the machine. */
export interface DiagnosticsDependencies {
	readonly run: (command: DiagnosticCommand) => CommandOutcome;
	readonly write: (file: string, content: string) => void;
}

/** What was recorded: the files written, the memory summary, and the out-of-memory kills found. */
export interface DiagnosticsRecord {
	readonly files: readonly string[];
	readonly memory: string;
	readonly oomKills: readonly string[];
}

/** Runs every {@link DIAGNOSTIC_COMMANDS} entry and writes its file; a command that fails is recorded, never fatal. */
export function recordDiagnostics({ run, write }: DiagnosticsDependencies, commands: readonly DiagnosticCommand[] = DIAGNOSTIC_COMMANDS): DiagnosticsRecord {
	const outcomes = commands.map((command: DiagnosticCommand): { command: DiagnosticCommand; outcome: CommandOutcome } => {
		const outcome = run(command);
		write(command.file, diagnosticFileContent(command, outcome));
		return { command, outcome };
	});
	const stdoutOf = (file: string): string => outcomes.find(({ command }): boolean => command.file === file)?.outcome.stdout ?? "";
	return {
		files: outcomes.map(({ command }): string => command.file),
		memory: stdoutOf(MEMORY_FILE),
		oomKills: oomKillLines(stdoutOf(KERNEL_LOG_FILE)),
	};
}

/** At most this many kill lines become annotations: GitHub shows a handful per step, and the file holds them all. */
export const MAX_OOM_ANNOTATIONS = 10;

/**
 * What the job's log says: an error annotation per out-of-memory kill (GitHub lists them on the run's summary
 * page), or a notice that the kernel killed nothing, so "was it memory?" is answered from the log alone.
 */
export function logLines(record: DiagnosticsRecord, outDir: string): string[] {
	const verdict =
		record.oomKills.length === 0
			? ["::notice title=No out-of-memory kill::The kernel log holds no out-of-memory kill for this job."]
			: record.oomKills.slice(0, MAX_OOM_ANNOTATIONS).map((line: string): string => `::error title=Kernel out-of-memory kill::${line.trim()}`);
	return [...verdict, "Memory at the end of the job (MiB):", record.memory.trimEnd(), `Recorded in ${outDir}: ${record.files.join(", ")}`];
}
