#!/usr/bin/env node
/**
 * Runs an installation command, retrying a failure (see retry.ts: installs only, never tests).
 *
 *   node packages/tooling/src/retry/cli.ts [--attempts 3] [--delay-ms 10000] -- pnpm install --frozen-lockfile
 *
 * Exits with the command's own status when every try failed (1 when a signal ended it or it could not start).
 */
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

import { DEFAULT_ATTEMPTS, DEFAULT_DELAY_MS, runWithRetries } from "./retry.ts";

const SEPARATOR = "--";
const USAGE = "retry: node packages/tooling/src/retry/cli.ts [--attempts N] [--delay-ms N] -- <command> [args...]";

/** The integer after `flag` among the options, its default when absent, or null when it is not a valid count. */
function optionValue(options: readonly string[], flag: string, fallback: number, minimum: number): number | null {
	const index = options.indexOf(flag);
	if (index === -1) {
		return fallback;
	}
	const value = Number(options.at(index + 1));
	return Number.isInteger(value) && value >= minimum ? value : null;
}

interface Invocation {
	readonly attempts: number;
	readonly delayMs: number;
	readonly command: string;
	readonly args: readonly string[];
}

function invocationOf(argv: readonly string[]): Invocation | null {
	const separator = argv.indexOf(SEPARATOR);
	const options = separator === -1 ? argv : argv.slice(0, separator);
	const [command, ...args] = separator === -1 ? [] : argv.slice(separator + 1);
	const attempts = optionValue(options, "--attempts", DEFAULT_ATTEMPTS, 1);
	const delayMs = optionValue(options, "--delay-ms", DEFAULT_DELAY_MS, 0);
	if (command === undefined || attempts === null || delayMs === null) {
		return null;
	}
	return { attempts, delayMs, command, args };
}

async function main(invocation: Invocation): Promise<void> {
	const { command, args } = invocation;
	const outcome = await runWithRetries(
		{ attempts: invocation.attempts, delayMs: invocation.delayMs, label: [command, ...args].join(" ") },
		{
			run: (): number | null => spawnSync(command, [...args], { stdio: "inherit" }).status,
			sleep: async (ms: number): Promise<void> => {
				await delay(ms);
			},
			log: (line: string): void => {
				process.stdout.write(`${line}\n`);
			},
		},
	);
	if (!outcome.succeeded) {
		process.exitCode = outcome.status ?? 1;
	}
}

const invocation = invocationOf(process.argv.slice(2));
if (invocation === null) {
	process.stderr.write(`${USAGE}\n`);
	process.exitCode = 1;
} else {
	await main(invocation);
}
