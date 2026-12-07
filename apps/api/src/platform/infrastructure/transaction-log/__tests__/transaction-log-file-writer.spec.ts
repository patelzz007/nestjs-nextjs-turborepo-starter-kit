import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TransactionLogFileWriter } from "../transaction-log-file-writer";
import { auditEntry, OCCURRED_AT, transactionLogConfig } from "./transaction-log-fixtures";

// The file mechanics (ordering, folder creation, failures, retention) are `@kit/transaction-log`'s tests; these check
// the API's binding: the config's time zone drives both the day files and the entry's printed time.
describe("TransactionLogFileWriter", () => {
	let root: string;
	let directory: string;

	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "transaction-log-"));
		directory = join(root, "logs", "transactions");
	});

	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	it("rolls over at midnight in the configured time zone, not at midnight UTC", async () => {
		const writer = new TransactionLogFileWriter(transactionLogConfig(directory));

		// 16:30 UTC on the 26th is 00:30 on the 27th in Kuala Lumpur.
		await writer.append(Date.UTC(2026, 9, 26, 15, 59, 59, 999), "before midnight\n\n");
		await writer.append(Date.UTC(2026, 9, 26, 16, 30, 0, 0), "after midnight\n\n");

		expect((await readdir(directory)).toSorted()).toEqual(["transactions-2026-10-26.txt", "transactions-2026-10-27.txt"]);
		expect(await readFile(join(directory, "transactions-2026-10-27.txt"), "utf8")).toBe("after midnight\n\n");
	});

	it("formats an entry with its time read in the log's time zone", () => {
		const writer = new TransactionLogFileWriter(transactionLogConfig(directory));

		expect(writer.format(auditEntry())).toContain("2026-10-26 09:44:26.123 +08:00  SUCCEEDED 201  POST /api/v1/rewards");
	});

	it("purges by the configured retention, counted in the configured time zone", async () => {
		const writer = new TransactionLogFileWriter(transactionLogConfig(directory));

		await expect(writer.purgeExpired(OCCURRED_AT)).resolves.toEqual({ cutoffDay: "2026-09-26", deletedFiles: [] });
	});
});
