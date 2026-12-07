import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DayFileLogWriter, DayFileNaming, type DayFileLogOptions } from "../index";

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
/** The test calendar: a fixed UTC+8 zone (no DST), like Kuala Lumpur. */
const UTC_PLUS_8_MS = 8 * MS_PER_HOUR;
/** Characters of `YYYY-MM-DD` at the start of an ISO string. */
const ISO_DATE_LENGTH = 10;
const RETENTION_DAYS = 30;

/** 26 October 2026, 01:44:26.123 UTC — 09:44:26.123 in UTC+8. */
const OCCURRED_AT = Date.UTC(2026, 9, 26, 1, 44, 26, 123);

function utcPlus8Day(epochMs: number): string {
	return new Date(epochMs + UTC_PLUS_8_MS).toISOString().slice(0, ISO_DATE_LENGTH);
}

const NAMING = new DayFileNaming("transactions-", ".txt");

function options(directory: string): DayFileLogOptions {
	return { directory, retentionDays: RETENTION_DAYS, localDayOf: utcPlus8Day, naming: NAMING };
}

describe("DayFileLogWriter", () => {
	let root: string;
	let directory: string;

	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "day-file-log-"));
		directory = join(root, "logs", "transactions");
	});

	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	it("creates the folder on the first write and appends entries in the order they were handed in", async () => {
		const writer = new DayFileLogWriter(options(directory));

		await Promise.all(["one\n\n", "two\n\n", "three\n\n"].map((text: string): Promise<void> => writer.append(OCCURRED_AT, text)));

		expect(await readFile(join(directory, "transactions-2026-10-26.txt"), "utf8")).toBe("one\n\ntwo\n\nthree\n\n");
	});

	it("starts a new file for each day", async () => {
		const writer = new DayFileLogWriter(options(directory));

		await writer.append(OCCURRED_AT, "today\n\n");
		await writer.append(OCCURRED_AT + MS_PER_DAY, "tomorrow\n\n");

		expect((await readdir(directory)).sort()).toEqual(["transactions-2026-10-26.txt", "transactions-2026-10-27.txt"]);
	});

	it("rolls over at midnight in the log's calendar, not at midnight UTC", async () => {
		const writer = new DayFileLogWriter(options(directory));

		// 16:30 UTC on the 26th is 00:30 on the 27th in UTC+8.
		await writer.append(Date.UTC(2026, 9, 26, 15, 59, 59, 999), "before midnight\n\n");
		await writer.append(Date.UTC(2026, 9, 26, 16, 30, 0, 0), "after midnight\n\n");

		expect(await readFile(join(directory, "transactions-2026-10-27.txt"), "utf8")).toBe("after midnight\n\n");
	});

	it("keeps writing after a failed write", async () => {
		// A file where the folder should be: every write fails until it is gone.
		await mkdir(join(root, "logs"), { recursive: true });
		await writeFile(directory, "not a folder");
		const writer = new DayFileLogWriter(options(directory));

		await expect(writer.append(OCCURRED_AT, "lost\n\n")).rejects.toThrow();
		await rm(directory);
		await writer.append(OCCURRED_AT, "kept\n\n");

		expect(await readFile(join(directory, "transactions-2026-10-26.txt"), "utf8")).toBe("kept\n\n");
	});

	it("flush and the shutdown hook wait for every append handed in so far", async () => {
		const writer = new DayFileLogWriter(options(directory));

		void writer.append(OCCURRED_AT, "pending\n\n");
		await writer.flush();
		void writer.append(OCCURRED_AT, "at shutdown\n\n");
		await writer.onApplicationShutdown();

		expect(await readFile(join(directory, "transactions-2026-10-26.txt"), "utf8")).toBe("pending\n\nat shutdown\n\n");
	});

	it("deletes only this log's day files past their retention, never another file", async () => {
		await mkdir(directory, { recursive: true });
		const names = ["transactions-2026-09-25.txt", "transactions-2026-09-26.txt", "transactions-2026-10-26.txt", "notes.txt", "transactions-2026-09-01.txt.gz"];
		await Promise.all(names.map((name: string): Promise<void> => writeFile(join(directory, name), "x")));
		const writer = new DayFileLogWriter(options(directory));

		const result = await writer.purgeExpired(OCCURRED_AT);

		expect(result).toEqual({ cutoffDay: "2026-09-26", deletedFiles: ["transactions-2026-09-25.txt"] });
		expect((await readdir(directory)).sort()).toEqual(["notes.txt", "transactions-2026-09-01.txt.gz", "transactions-2026-09-26.txt", "transactions-2026-10-26.txt"]);
	});

	it("has nothing to purge before the first write", async () => {
		const writer = new DayFileLogWriter(options(directory));

		await expect(writer.purgeExpired(OCCURRED_AT)).resolves.toEqual({ cutoffDay: "2026-09-26", deletedFiles: [] });
	});

	it("reports a folder it cannot list", async () => {
		await mkdir(join(root, "logs"), { recursive: true });
		await writeFile(directory, "not a folder");
		const writer = new DayFileLogWriter(options(directory));

		await expect(writer.purgeExpired(OCCURRED_AT)).rejects.toThrow();
	});
});

describe("DayFileNaming", () => {
	it("names a day's file and reads the day back", () => {
		expect(NAMING.fileName("2026-10-26")).toBe("transactions-2026-10-26.txt");
		expect(NAMING.dayOf("transactions-2026-10-26.txt")).toBe("2026-10-26");
	});

	it("recognises only its own files", () => {
		expect(NAMING.dayOf("transactions-2026-10-26.txt.gz")).toBeNull();
		expect(NAMING.dayOf("exports-2026-10-26.txt")).toBeNull();
		expect(NAMING.dayOf("transactions-latest.txt")).toBeNull();
	});
});
