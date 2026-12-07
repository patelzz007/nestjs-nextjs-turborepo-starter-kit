import { describe, expect, it } from "vitest";

import { captureDeadLetterPayload } from "../dead-letter";
import type { AnalyticsEventRow, DeadLetterInput } from "../inbox";
import { PgInboxStore } from "../pg-inbox-store";
import { RecordingPool, result } from "./recording-pool";

// The inbox ledger SQL of `PgInboxStore` (claims, analytics rows, dead letters and their retention), against a
// recording pool: which statements run, with which values, in which transaction and under which lock.

const EVENT_ID = "0b8f5a52-6a3c-4c3e-9d8e-5d8b5f0f4a11";
const CONSUMER = "analytics-warehouse";
const NOW = 1_800_000_000_000;
const BATCH = 500;
const PAYLOAD_CAP_BYTES = 4;

const ROW: AnalyticsEventRow = {
	eventId: EVENT_ID,
	topic: "platform.auth",
	eventType: "auth.signed_in",
	correlationId: null,
	partitionKey: "user-1",
	payload: { eventId: EVENT_ID, type: "auth.signed_in", correlationId: null, tenantId: null, occurredAt: NOW },
	occurredAt: NOW,
};

const DEAD_LETTER: DeadLetterInput = {
	consumer: CONSUMER,
	topic: "platform.auth",
	partition: 2,
	offset: "41",
	eventId: null,
	reason: "MALFORMED_JSON",
	error: "Unexpected token",
	attempts: 1,
	payload: null,
};

describe("PgInboxStore — inbox ledger", () => {
	it("claims an event once: a second claim of the same event inserts nothing and reports a duplicate", async () => {
		const pool = new RecordingPool();
		pool.answers = [{ match: `INSERT INTO public."InboxProcessedEvent"`, result: result([], 1) }];
		const store = new PgInboxStore(pool);

		await expect(store.inTransaction((tx) => tx.claim({ consumer: CONSUMER, eventId: EVENT_ID, topic: "platform.auth", eventType: "auth.signed_in" }))).resolves.toBe(true);
		expect(pool.valuesOf(`"InboxProcessedEvent"`)).toStrictEqual([CONSUMER, EVENT_ID, "platform.auth", "auth.signed_in"]);

		pool.answers = [];
		await expect(store.inTransaction((tx) => tx.claim({ consumer: CONSUMER, eventId: EVENT_ID, topic: "platform.auth", eventType: "auth.signed_in" }))).resolves.toBe(false);
	});

	it("writes the metadata-only analytics row keyed by the event id, its payload as JSON", async () => {
		const pool = new RecordingPool();
		const store = new PgInboxStore(pool);

		await store.inTransaction((tx) => tx.insertAnalyticsEvent(ROW));

		expect(pool.texts()).toStrictEqual(["BEGIN", `INSERT INTO public."AnalyticsEvent"`, "COMMIT"]);
		expect(pool.valuesOf(`"AnalyticsEvent"`)).toStrictEqual([EVENT_ID, "platform.auth", "auth.signed_in", null, "user-1", JSON.stringify(ROW.payload), NOW]);
	});

	it("parks a tombstone with no stored value", async () => {
		const pool = new RecordingPool();

		await new PgInboxStore(pool).park(DEAD_LETTER);

		expect(pool.valuesOf(`"InboxDeadLetter"`)?.slice(1)).toStrictEqual([
			CONSUMER,
			"platform.auth",
			2,
			"41",
			null,
			"MALFORMED_JSON",
			"Unexpected token",
			1,
			null,
			null,
			null,
			false,
		]);
	});

	it("parks a cut value with its whole size and hash, marked truncated", async () => {
		const pool = new RecordingPool();
		const payload = captureDeadLetterPayload(Buffer.from("not json at all"), PAYLOAD_CAP_BYTES);

		await new PgInboxStore(pool).park({ ...DEAD_LETTER, payload });

		expect(pool.valuesOf(`"InboxDeadLetter"`)?.slice(-4)).toStrictEqual([payload.bytes, payload.sizeBytes, payload.sha256, true]);
	});

	it.each([
		["inbox_claims", `DELETE FROM public."InboxProcessedEvent"`],
		["dead_letters", `DELETE FROM public."InboxDeadLetter"`],
	] satisfies [Parameters<PgInboxStore["purgeBatch"]>[0], string][])(
		"purges one bounded batch of %s under its lock, oldest first",
		async (ledger, statement): Promise<void> => {
			const pool = new RecordingPool();
			pool.answers = [{ match: statement, result: result([], 3) }];

			await expect(new PgInboxStore(pool).purgeBatch(ledger, CONSUMER, NOW, BATCH)).resolves.toStrictEqual({ acquired: true, deleted: 3 });
			expect(pool.valuesOf(statement)).toStrictEqual([CONSUMER, NOW, BATCH]);
			expect(pool.texts().at(-1)).toBe("COMMIT");
		},
	);

	it("counts a purge whose row count the driver did not report as nothing deleted", async () => {
		const pool = new RecordingPool();
		pool.answers = [{ match: "DELETE FROM", result: result([], null) }];
		const store = new PgInboxStore(pool);

		await expect(store.purgeBatch("inbox_claims", CONSUMER, NOW, BATCH)).resolves.toStrictEqual({ acquired: true, deleted: 0 });
		await expect(store.flagPurgeBatch("flag_exposures", NOW, BATCH)).resolves.toStrictEqual({ acquired: true, deleted: 0 });
	});

	it("deletes nothing while another instance holds the purge lock", async () => {
		const pool = new RecordingPool();
		pool.lockFree = false;

		await expect(new PgInboxStore(pool).purgeBatch("dead_letters", CONSUMER, NOW, BATCH)).resolves.toStrictEqual({ acquired: false });
		expect(pool.statements.some((statement) => statement.text.includes("DELETE"))).toBe(false);
	});
});
