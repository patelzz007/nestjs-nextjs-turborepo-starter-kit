// ============================================
// day-file-log-writer.ts — append text to one file per local day, and delete days past their retention
// ============================================
// All I/O is asynchronous (libuv's thread pool), so no request thread ever waits on the disk. Appends from this
// process are chained: each starts once the one before it settled, so entries land whole and in the order they were
// handed in, never interleaved; every entry is a single `appendFile` (O_APPEND) call. The folder is created on the
// first write that finds it missing. A failed write rejects ITS promise only — later appends still run.
//
// Design: Single Responsibility (files only — what an entry looks like is the caller's); Strategy for the calendar
// (`localDayOf` is injected, so the writer needs no time-zone database and tests need no real clock); Open/Closed —
// a product extends it (e.g. adds its own `format(entry)`) without editing it.

import { appendFile, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import type { DayFileNaming } from "./day-file-naming";

/** 24 hours: the retention counts back this far per day, then takes the day it lands on in the log's calendar. */
const MS_PER_DAY: number = 24 * 60 * 60 * 1000;

/** Node's error code for a missing file or folder. */
const NOT_FOUND_CODE = "ENOENT";

/**
 * Whether `error` is Node's "no such file or directory".
 *
 * **Design:** Pure predicate.
 */
function isNotFound(error: Error): boolean {
	return "code" in error && error.code === NOT_FOUND_CODE;
}

/** How a {@link DayFileLogWriter} is configured. */
export interface DayFileLogOptions {
	/** The folder of the day files (absolute; created on the first write). */
	readonly directory: string;
	/** Day files older than this many days (counted back from "now" in the log's calendar) are deleted. */
	readonly retentionDays: number;
	/** The calendar day (`YYYY-MM-DD`) an instant falls on, in the log's time zone. */
	readonly localDayOf: (epochMs: number) => string;
	/** How a day's file is named. */
	readonly naming: DayFileNaming;
}

/** What one retention run removed. */
export interface DayFileLogPurgeResult {
	/** Day files older than this day (in the log's calendar) were deleted. */
	readonly cutoffDay: string;
	/** The deleted files' names. */
	readonly deletedFiles: readonly string[];
}

/**
 * Appends text to the day file of an instant, and deletes day files past their retention.
 *
 * **How to use:** `const writer = new DayFileLogWriter({ directory, retentionDays: 30, localDayOf, naming })`;
 * `await writer.append(occurredAt, text)`; `await writer.purgeExpired(Date.now())` on a timer; `await writer.flush()`
 * before exit (NestJS calls `onApplicationShutdown` by name when the writer is a provider).
 * **Where to use:** any append-only, human-readable log kept per day (transactions, exports, operator journals).
 * **Design:** SRP + injected calendar strategy (see the file header).
 */
export class DayFileLogWriter {
	private readonly _options: DayFileLogOptions;

	/** The last append in the chain (never rejects: a failure stays on its own promise). */
	private _tail: Promise<void> = Promise.resolve();

	/**
	 * Binds the options.
	 *
	 * **How to use:** construct once per log folder.
	 * **Where to use:** the log's wiring (a factory provider, or by hand in a CLI).
	 * **Design:** Constructor injection (the calendar strategy comes in here).
	 */
	public constructor(options: DayFileLogOptions) {
		this._options = options;
	}

	/**
	 * Appends `text` to the day file of `occurredAt`. Rejects when the write failed; later appends still run.
	 *
	 * **How to use:** `void writer.append(entry.occurredAt, render(entry)).catch(report)` to stay off the request path.
	 * **Where to use:** the log's sink (direct, or a queue worker).
	 * **Design:** Chain of promises — order kept, failures isolated.
	 */
	public append(occurredAt: number, text: string): Promise<void> {
		const file: string = join(this._options.directory, this._options.naming.fileName(this._options.localDayOf(occurredAt)));
		const write: Promise<void> = this._tail.then((): Promise<void> => this.write(file, text));
		this._tail = write.catch((): void => undefined);
		return write;
	}

	/**
	 * Resolves once every append handed in so far has settled.
	 *
	 * **How to use:** `await writer.flush()` before reading the file or exiting.
	 * **Where to use:** shutdown, tests.
	 * **Design:** Query over the chain.
	 */
	public flush(): Promise<void> {
		return this._tail;
	}

	/**
	 * Deletes this log's day files older than the retention allows, counted back from `nowEpochMs`. Other files in the
	 * folder are never touched; a file another process already deleted is skipped.
	 *
	 * **How to use:** `await writer.purgeExpired(Date.now())` at boot and then periodically.
	 * **Where to use:** a retention scheduler on every instance that writes the folder.
	 * **Design:** Command returning what it did.
	 */
	public async purgeExpired(nowEpochMs: number): Promise<DayFileLogPurgeResult> {
		const cutoffDay: string = this._options.localDayOf(nowEpochMs - this._options.retentionDays * MS_PER_DAY);
		const names: string[] = await this.fileNames();
		const expired: string[] = names.filter((name: string): boolean => {
			const day: string | null = this._options.naming.dayOf(name);
			return day !== null && day < cutoffDay;
		});
		// `force`: another instance sharing the folder may have deleted the same file first.
		await Promise.all(expired.map((name: string): Promise<void> => rm(join(this._options.directory, name), { force: true })));
		return { cutoffDay, deletedFiles: expired };
	}

	/**
	 * Waits for pending appends (NestJS calls this by name on shutdown when the writer is a provider).
	 *
	 * **How to use:** nothing to call by hand outside NestJS — use {@link flush}.
	 * **Where to use:** NestJS shutdown.
	 * **Design:** Lifecycle hook delegating to `flush`.
	 */
	public async onApplicationShutdown(): Promise<void> {
		await this.flush();
	}

	/**
	 * One append, creating the folder when it is missing.
	 *
	 * **Design:** Retry once after creating the folder; any other failure propagates.
	 */
	private async write(file: string, text: string): Promise<void> {
		try {
			await appendFile(file, text, "utf8");
		} catch (error) {
			if (!(error instanceof Error) || !isNotFound(error)) {
				throw error;
			}
			await mkdir(this._options.directory, { recursive: true });
			await appendFile(file, text, "utf8");
		}
	}

	/**
	 * The folder's entries; none before the first write.
	 *
	 * **Design:** Missing folder = empty listing.
	 */
	private async fileNames(): Promise<string[]> {
		try {
			return await readdir(this._options.directory);
		} catch (error) {
			if (error instanceof Error && isNotFound(error)) {
				return [];
			}
			throw error;
		}
	}
}
