#!/usr/bin/env node
/**
 * Wait until every URL answers 2xx/3xx (readiness), or exit 1 after the
 * timeout listing what each pending URL last answered.
 *
 *   node packages/tooling/src/wait-for-http/cli.ts --timeout-ms 120000 http://localhost:8080/health/ready http://localhost:3000/
 */
import { setTimeout as delay } from "node:timers/promises";

import { REQUEST_TIMEOUT_MS, waitForHttp } from "./wait-for-http.ts";
import { CaughtErrorSchema, caughtMessage } from "../shared/caught-message.ts";

const DEFAULT_TIMEOUT_MS = 120_000;

function parseArgs(argv: readonly string[]): { timeoutMs: number; urls: string[] } {
	const timeoutIndex = argv.indexOf("--timeout-ms");
	const timeoutMs = timeoutIndex === -1 ? DEFAULT_TIMEOUT_MS : Number(argv[timeoutIndex + 1]);
	if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
		throw new Error("--timeout-ms must be a positive integer");
	}
	// The value after `--timeout-ms` is not a URL; without the flag every other argument is one.
	const timeoutValueIndex = timeoutIndex === -1 ? -1 : timeoutIndex + 1;
	const urls = argv.filter((arg, index) => !arg.startsWith("--") && index !== timeoutValueIndex);
	if (urls.length === 0) {
		throw new Error("pass at least one URL");
	}
	for (const url of urls) {
		new URL(url); // throws on a malformed URL
	}
	return { timeoutMs, urls };
}

async function main(): Promise<void> {
	const { timeoutMs, urls } = parseArgs(process.argv.slice(2));
	const result = await waitForHttp({
		urls,
		timeoutMs,
		fetchStatus: async (url) => (await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })).status,
		now: () => Date.now(),
		sleep: delay,
	});
	if (result.ready) {
		process.stdout.write(`Ready: ${urls.join(", ")}\n`);
		return;
	}
	process.stderr.write(`Not ready after ${String(timeoutMs)} ms:\n`);
	for (const { url, lastState } of result.pending) {
		process.stderr.write(`  - ${url}: ${lastState}\n`);
	}
	process.exitCode = 1;
}

main().catch((error: unknown) => {
	process.stderr.write(`wait-for-http failed: ${caughtMessage(CaughtErrorSchema.safeParse(error), String(error))}\n`);
	process.exitCode = 1;
});
