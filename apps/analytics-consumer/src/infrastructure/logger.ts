import type { ConsumerLogEntry, ConsumerLogger } from "@workspace/analytics-inbox";

type LogLevel = "info" | "warn" | "error";

/**
 * One JSON object per line on stdout/stderr — structured, queryable (rules/12). The level, service and timestamp
 * win over same-named fields of the entry.
 *
 * **How to use:** `formatLogLine("analytics-consumer", "info", { event: "x" }, Date.now())`.
 * **Where to use:** {@link createConsoleJsonLogger}; tests assert on the line.
 * **Design:** pure formatter (SRP), separate from where the line is written.
 */
export function formatLogLine(service: string, level: LogLevel, entry: ConsumerLogEntry, timestampEpochMs: number): string {
	return JSON.stringify({ ...entry, level, service, timestampEpochMs });
}

/**
 * A `ConsumerLogger` that writes JSON lines to the console: info to stdout, warn and error to stderr.
 *
 * **How to use:** `const logger = createConsoleJsonLogger("analytics-consumer");`.
 * **Where to use:** the worker's entry point and its CLIs.
 * **Design:** Adapter — the console behind the inbox package's `ConsumerLogger` port; the clock is injectable.
 */
export function createConsoleJsonLogger(service: string, now: () => number = Date.now): ConsumerLogger {
	return {
		info: (entry: ConsumerLogEntry): void => {
			console.log(formatLogLine(service, "info", entry, now()));
		},
		warn: (entry: ConsumerLogEntry): void => {
			console.warn(formatLogLine(service, "warn", entry, now()));
		},
		error: (entry: ConsumerLogEntry): void => {
			console.error(formatLogLine(service, "error", entry, now()));
		},
	};
}
