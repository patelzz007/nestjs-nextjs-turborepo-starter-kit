// ============================================
// day-file-naming.ts — `<prefix>YYYY-MM-DD<extension>`, and back
// ============================================
// Design: Value Object (immutable prefix + extension); the inverse (`dayOf`) recognises only its own files, so a
// retention run never touches anything else in the folder.

/** A calendar day as written in a file name: `2026-10-26`. */
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * How a day's file is named.
 *
 * **How to use:** `new DayFileNaming("transactions-", ".txt").fileName("2026-10-26")` → `transactions-2026-10-26.txt`;
 * `dayOf(name)` gives the day back, or `null` for any other file.
 * **Where to use:** a {@link DayFileLogWriter}'s options, and anything that lists the log's files.
 * **Design:** Value Object.
 */
export class DayFileNaming {
	/** Written before the day. */
	public readonly prefix: string;

	/** Written after the day (with its dot). */
	public readonly extension: string;

	/**
	 * Binds the prefix and the extension.
	 *
	 * **How to use:** once per log, as a constant.
	 * **Where to use:** the log's wiring.
	 * **Design:** Constructor of an immutable value.
	 */
	public constructor(prefix: string, extension: string) {
		this.prefix = prefix;
		this.extension = extension;
	}

	/**
	 * The file name of `day` (`YYYY-MM-DD`).
	 *
	 * **How to use:** `naming.fileName(localDay)`.
	 * **Where to use:** when appending.
	 * **Design:** Pure formatter.
	 */
	public fileName(day: string): string {
		return `${this.prefix}${day}${this.extension}`;
	}

	/**
	 * The day (`YYYY-MM-DD`) of one of this log's files, or `null` for any other file (another prefix or extension, a
	 * compressed copy, a note someone left in the folder).
	 *
	 * **How to use:** `naming.dayOf(fileName)`.
	 * **Where to use:** retention, listings.
	 * **Design:** Pure parser, the inverse of {@link fileName}.
	 */
	public dayOf(fileName: string): string | null {
		if (!fileName.startsWith(this.prefix) || !fileName.endsWith(this.extension)) {
			return null;
		}
		const day: string = fileName.slice(this.prefix.length, fileName.length - this.extension.length);
		return DAY_PATTERN.test(day) ? day : null;
	}
}
