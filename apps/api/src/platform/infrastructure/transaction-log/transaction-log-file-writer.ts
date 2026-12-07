import { DayFileLogWriter, type DayFileLogPurgeResult } from "@kit/transaction-log";
import type { OnApplicationShutdown } from "@nestjs/common";

import type { TransactionLogConfig } from "../../../config/api-config.schema";
import { resolveFromWorkspaceRoot } from "../utils/workspace-root";
import type { HttpAuditEntry } from "../audit/http-audit-entry";
import { formatTransactionLogEntry, localDayOf, TRANSACTION_LOG_FILE_NAMING } from "./transaction-log-format";

/** What one retention run removed (`@kit/transaction-log`'s result). */
export type TransactionLogPurgeResult = DayFileLogPurgeResult;

/**
 * The API's transaction-log files: `@kit/transaction-log`'s day-file writer under the configured folder (a relative
 * folder is taken from the monorepo root: `<repo>/.artifacts/logs/transactions`), with days read in the log's time
 * zone (TRANSACTION_LOG_TIME_ZONE), plus the API's own entry format.
 *
 * Built by `TransactionLogModule` from the validated config (a factory provider), and by hand where there is no Nest
 * container (the CLI bootstrap).
 *
 * **How to use:** `new TransactionLogFileWriter(config)`; `format(entry)` then `append(entry.occurredAt, text)`.
 * **Where to use:** the transaction-log strategies, the queue worker and the retention scheduler.
 * **Design:** Inheritance (Open/Closed) — the kit's writer extended with the product's format; the kit owns the files.
 */
export class TransactionLogFileWriter extends DayFileLogWriter implements OnApplicationShutdown {
	private readonly timeZone: string;

	/**
	 * The writer over the config's folder, retention and time zone.
	 *
	 * **How to use:** pass the validated config.
	 * **Where to use:** the factory provider and the CLI bootstrap.
	 * **Design:** Adapter — the API config shaped as the kit's options.
	 */
	public constructor(config: TransactionLogConfig) {
		super({
			directory: resolveFromWorkspaceRoot(config.directory, process.cwd()),
			retentionDays: config.retentionDays,
			localDayOf: (epochMs: number): string => localDayOf(epochMs, config.timeZone),
			naming: TRANSACTION_LOG_FILE_NAMING,
		});
		this.timeZone = config.timeZone;
	}

	/**
	 * `entry` as the text of one log entry, its time read in the log's time zone.
	 *
	 * **How to use:** `writer.format(entry)`.
	 * **Where to use:** before `append`, or when queueing an entry.
	 * **Design:** Delegates to the pure formatter.
	 */
	public format(entry: HttpAuditEntry): string {
		return formatTransactionLogEntry(entry, this.timeZone);
	}
}
