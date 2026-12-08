/**
 * Runs an installation command again when it fails, a few times with a pause between: a registry or download
 * that drops a connection fails an install for a reason that is gone a few seconds later. For installation
 * steps only (`pnpm install`, `go install`, `playwright install`), never for a test: a test that fails needs
 * fixing, and a second try would hide it (the retry workflow test holds every use to an install).
 * Node's built-in modules only: it wraps `pnpm install`, so nothing is installed when it runs.
 */

/** Three tries: one hiccup and one more, without stretching a real outage into minutes. */
export const DEFAULT_ATTEMPTS = 3;
/** Ten seconds between tries: long enough for a dropped connection or a registry blip to clear. */
export const DEFAULT_DELAY_MS = 10_000;

const MS_PER_SECOND = 1_000;

/** How the command is retried, and how it is named in the log. */
export interface RetryPolicy {
	readonly attempts: number;
	readonly delayMs: number;
	readonly label: string;
}

/** What {@link runWithRetries} needs from the machine. */
export interface RetryDependencies {
	/** Runs the command once; its exit status (null when a signal ended it, or it could not start). */
	readonly run: () => number | null;
	readonly sleep: (ms: number) => Promise<void>;
	/** Writes a line of the job's log. */
	readonly log: (line: string) => void;
}

/** How the retries ended: the last exit status, and how many tries it took. */
export interface RetryOutcome {
	readonly succeeded: boolean;
	readonly status: number | null;
	readonly tries: number;
}

/** Runs the command until it succeeds or `attempts` tries failed, warning in the log before each new try. */
export async function runWithRetries({ attempts, delayMs, label }: RetryPolicy, { run, sleep, log }: RetryDependencies): Promise<RetryOutcome> {
	let status: number | null = null;
	for (let tries = 1; tries <= attempts; tries += 1) {
		status = run();
		if (status === 0) {
			return { succeeded: true, status, tries };
		}
		if (tries < attempts) {
			log(
				`::warning title=Retrying an install::${label} failed (try ${String(tries)} of ${String(attempts)}, exit ${String(status)}); trying again in ${String(delayMs / MS_PER_SECOND)} s`,
			);
			await sleep(delayMs);
		}
	}
	log(`::error title=Install failed::${label} failed ${String(attempts)} times (last exit ${String(status)})`);
	return { succeeded: false, status, tries: attempts };
}
