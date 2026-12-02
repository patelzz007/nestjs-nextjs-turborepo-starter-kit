import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";

/** How many random bytes the secret holds. */
const RANDOM_BYTE_COUNT = 128;

/** Runs a shell command and answers its standard output (a test passes one that fails). */
export type ShellCommand = (command: string) => string;

const runShellCommand: ShellCommand = (command: string): string => execSync(command, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/** 128 random bytes encoded as a single-line base64 string (`openssl rand -base64 128`), from Node's own generator when openssl cannot run. */
export function opensslRandBase64OneLine(run: ShellCommand = runShellCommand): string {
	try {
		return run(`openssl rand -base64 ${String(RANDOM_BYTE_COUNT)}`).replace(/\s+/g, "");
	} catch {
		return randomBytes(RANDOM_BYTE_COUNT).toString("base64");
	}
}
