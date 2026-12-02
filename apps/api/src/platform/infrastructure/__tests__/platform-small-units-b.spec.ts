import "reflect-metadata";

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { epochMs, type EpochMs } from "@workspace/shared";

import { localAppCache } from "../../../../e2e/support/local-app-cache";
import { transactionLogConfig } from "../transaction-log/__tests__/transaction-log-fixtures";
import { FixedClock } from "../../application/__tests__/fixed-clock";
import type { TenantRouteLookup } from "../../application/tenancy/tenant-source.port";
import { IdempotencyResponseNotStorableError } from "../idempotency/idempotency.errors";
import { LoggerOperationalAlerts } from "../logging/logger-operational-alerts";
import { buildListOrder } from "../persistence/list-query/list-order";
import { toPrismaEqualityFilter, toPrismaNullableComparableFilter, toPrismaNullableEqualityFilter } from "../persistence/list-query/prisma-filter";
import { minorUnitsToNumber } from "../persistence/minor-units";
import { CachedTenantRateLimitOverrides, type TenantRateLimitOverrideSource } from "../rate-limiting/overrides/cached-tenant-rate-limit-overrides";
import { assertStrictlyInsideRoot, InvalidLocalObjectPathError, resolveLocalObjectPath } from "../storage/adapters/local/local-object-path.util";
import { LocalTransferTokenService } from "../storage/adapters/local/local-transfer-token.service";
import { streamChunkToBuffer } from "../storage/utils/object-stream.util";
import { sanitizeFileName } from "../storage/utils/sanitize-file-name.util";
import { sanitizePostgresText } from "../storage/utils/sanitize-postgres-text.util";
import { CachedTenantRouteLookup } from "../tenancy/cached-tenant-route.lookup";
import { throttlerPolicyName } from "../throttling/rate-limiter-throttler.storage";
import { TransactionLogFileWriter } from "../transaction-log/transaction-log-file-writer";
import { eventBusAfterCommitPublisher } from "../unit-of-work/unit-of-work.module";
import { mapWithConcurrency } from "../utils/map-with-concurrency";
import { serializePreSerializationValue } from "../utils/serialize-pre-serialization-value";
import { DomainEvent } from "../../domain/domain-event";

const NOT_USED = new Error("not used by this test");
const FILE_ID = "019a0000-0000-7000-8000-0000000000c1";

class SomethingHappened extends DomainEvent {
	public readonly eventName = "platform.SomethingHappened";

	public constructor(occurredAt: EpochMs) {
		super(occurredAt);
	}
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("storage helpers", () => {
	it("names a file by its last path segment, or 'document' when nothing is left", () => {
		expect(sanitizeFileName("C:\\Users\\ann\\scan.pdf")).toBe("scan.pdf");
		expect(sanitizeFileName("folder/")).toBe("document");
	});

	it("cuts text to the column, drops NUL characters, and turns any byte chunk into a buffer", () => {
		expect(sanitizePostgresText("ab\u0000cdef", 3)).toBe("abc");
		expect(streamChunkToBuffer(new Uint8Array([104, 105]))).toStrictEqual(Buffer.from("hi"));
		expect(streamChunkToBuffer("hi")).toStrictEqual(Buffer.from("hi"));
	});

	it("re-checks a resolved local path: strictly inside the root, never the root itself, a look-alike sibling or outside", () => {
		expect(assertStrictlyInsideRoot("/var/storage", "/var/storage/a/b.png")).toBe("/var/storage/a/b.png");
		expect(assertStrictlyInsideRoot("/", "/a.png")).toBe("/a.png");
		for (const outside of ["/var/storage", "/var/storage-old/a.png", "/etc/passwd"]) {
			expect(() => assertStrictlyInsideRoot("/var/storage", outside)).toThrow(InvalidLocalObjectPathError);
		}
		expect(resolveLocalObjectPath("/var/storage", "private", "a/b.png")).toBe("/var/storage/private/a/b.png");
	});

	it("refuses to sign a transfer token whose payload does not validate", () => {
		const tokens = new LocalTransferTokenService();

		expect(() => tokens.signDownload({ fileId: FILE_ID, container: "private", path: "a/b.png", disposition: null, fileName: null }, Number.NaN)).toThrow();
	});
});

describe("persistence helpers", () => {
	it("passes a number through, and adds the tie-breaker after an empty sort in ascending order", () => {
		expect(minorUnitsToNumber(1_250)).toBe(1_250);
		expect(buildListOrder({ terms: [], isDefault: true }, { columns: {}, tieBreaker: (direction: string): string => `id ${direction}` }).orderBy).toStrictEqual(["id asc"]);
	});

	it("reads a filter with no operators as no filter", () => {
		expect(toPrismaNullableComparableFilter({})).toBeUndefined();
		expect(toPrismaEqualityFilter({})).toBeUndefined();
		expect(toPrismaNullableEqualityFilter({})).toBeUndefined();
	});

	it("serializes records without their absent fields", () => {
		expect(serializePreSerializationValue({ kept: 1, dropped: undefined })).toStrictEqual({ kept: 1 });
	});

	it("reports the first failing task by its position, whichever settled first", async () => {
		const failure = mapWithConcurrency([1, 2, 3], 3, async (item: number): Promise<number> => {
			if (item === 1) {
				await new Promise<void>((resolve): void => {
					setTimeout(resolve, 5);
				});
			}
			if (item !== 2) {
				throw new Error(`task ${String(item)} failed`);
			}
			return item;
		});

		await expect(failure).rejects.toThrow("task 1 failed");
	});
});

describe("platform adapters", () => {
	it("lists a tenant's rate-limit overrides through the store, and reads a tenant route by id", async () => {
		const store: TenantRateLimitOverrideSource = {
			liveForTenant: () => Promise.reject(NOT_USED),
			list: () => Promise.resolve([]),
			set: () => Promise.reject(NOT_USED),
			remove: () => Promise.reject(NOT_USED),
		};
		const routes: TenantRouteLookup = { findLiveById: () => Promise.resolve(null), findLiveByRouteKey: () => Promise.reject(NOT_USED) };

		await expect(new CachedTenantRateLimitOverrides(store, new FixedClock(epochMs(0)), localAppCache()).list("user-1")).resolves.toStrictEqual([]);
		await expect(new CachedTenantRouteLookup(routes, localAppCache()).findLiveById("tenant-1")).resolves.toBeNull();
	});

	it("counts an unknown throttler under its own name, and publishes committed events on the event bus", async () => {
		const published: DomainEvent[] = [];
		const event = new SomethingHappened(epochMs(0));

		await eventBusAfterCommitPublisher({ publish: (each: DomainEvent): void => void published.push(each) }).publish(event);

		expect(throttlerPolicyName("custom")).toBe("custom");
		expect(published).toStrictEqual([event]);
	});

	it("raises an operational alert as an error log line, and names a response it could not store", () => {
		const error = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);

		new LoggerOperationalAlerts().raise({ event: "outbox.stuck", message: "The outbox is stuck", facts: { rows: 3 } });

		expect(error).toHaveBeenCalledWith({ alert: true, event: "outbox.stuck", message: "The outbox is stuck", rows: 3 });
		expect(new IdempotencyResponseNotStorableError().name).toBe("IdempotencyResponseNotStorableError");
	});

	it("passes on a failure to list the transaction log's folder that is not its absence", async () => {
		const directory = await mkdtemp(join(tmpdir(), "transaction-log-"));
		const notAFolder = join(directory, "file");
		await writeFile(notAFolder, "");
		try {
			const writer = new TransactionLogFileWriter(transactionLogConfig(notAFolder));

			await expect(writer.purgeExpired(Date.now())).rejects.toThrow(/ENOTDIR/);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});
});
