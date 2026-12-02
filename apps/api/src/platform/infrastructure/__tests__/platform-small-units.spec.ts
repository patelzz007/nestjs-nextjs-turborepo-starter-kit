import "reflect-metadata";

import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../e2e/support/test-api-env";
import type { TenantSource } from "../../application/tenancy/tenant-source.port";
import { auditErrorDetail } from "../audit/audit-error-detail";
import { createAppCache } from "../cache/app-cache.module";
import { GcmCacheCipher } from "../cache/cache-cipher";
import { CacheInvalidationBus } from "../cache/cache-invalidation-bus";
import { opensslRandBase64OneLine } from "../crypto/openssl-rand-base64";
import { RewardCodeHasher, RewardCodeHashKeyRingEmptyError } from "../crypto/reward-code-hasher";
import { gcmDecrypt, gcmEncrypt, GcmEnvelopeError } from "../encryption/aes-256-gcm";
import { createTenantKeyManagement } from "../encryption/kms/tenant-key-management.factory";
import { readEdgeLocation } from "../http/edge-location";
import { parseUserAgent } from "../http/user-agent";
import { IdempotencyLedgerService } from "../idempotency/idempotency-ledger.service";
import { IdempotencyRecordRepository } from "../idempotency/idempotency-record.repository";
import { idempotencyRetentionModule } from "../idempotency/idempotency.module";
import { IdempotencyRetentionIntervalModule } from "../idempotency/idempotency-retention-interval.module";
import { IdempotencyRetentionQueueModule } from "../idempotency/idempotency-retention-queue.module";
import { IdempotencyRequestInProgressError } from "../idempotency/idempotency.errors";
import { InMemoryIdempotencyKeyLocks } from "../idempotency/__tests__/fakes/in-memory-idempotency-key-locks";
import { GracefulShutdownService } from "../lifecycle/graceful-shutdown.service";
import { appMessagingModule } from "../messaging/app-messaging.module";
import { NodeOperatorIdentityProvider, UNKNOWN_OPERATOR_FIELD } from "../operator-identity";
import { OutboxQueueModule } from "../outbox/outbox-queue.module";
import { selectTenantSource } from "../tenancy/tenancy.module";

const KEY = Buffer.alloc(32, 7);
const NOT_USED = new Error("not used by this test");
/** 32 bytes of 0x06, base64 — a TEST-ONLY cache key. */
const CACHE_KEY = Buffer.alloc(32, 6).toString("base64");

afterEach(() => {
	vi.restoreAllMocks();
});

describe("NodeOperatorIdentityProvider", () => {
	it("names the OS user and the host, or 'unknown' when the system cannot say", () => {
		const unknown = new NodeOperatorIdentityProvider({
			userInfo: (): { readonly username: string } => {
				throw new Error("no passwd entry");
			},
			hostname: (): string => "",
		});

		expect(unknown.current()).toStrictEqual({ osUser: UNKNOWN_OPERATOR_FIELD, host: UNKNOWN_OPERATOR_FIELD });
		expect(new NodeOperatorIdentityProvider().current().host).not.toBe("");
	});
});

describe("auditErrorDetail", () => {
	it("names an error whose name was blanked as a plain Error", () => {
		const blank = new Error("boom");
		blank.name = "";

		expect(auditErrorDetail(blank, { withStack: false, workingDirectory: "/app" })).toMatchObject({ type: "Error" });
	});
});

describe("the key rings", () => {
	it("refuse to start without a key", () => {
		expect(() => new GcmCacheCipher({})).toThrow("CACHE_ENCRYPTION_KEYS has no key for its highest version");
		expect(() => new RewardCodeHasher({}).hash("ABC123")).toThrow(RewardCodeHashKeyRingEmptyError);
	});

	it("refuse a malformed or tampered envelope", () => {
		const sealed = gcmEncrypt(KEY, Buffer.from("secret"));

		expect(() => gcmDecrypt(KEY, { ...sealed, iv: Buffer.alloc(3) })).toThrow(GcmEnvelopeError);
		expect(() => gcmDecrypt(Buffer.alloc(32, 9), sealed)).toThrow(/Envelope failed authentication/);
	});

	it("makes 128 random bytes with openssl, or with Node's own generator when openssl cannot run", () => {
		const missing = (): string => {
			throw new Error("openssl: command not found");
		};

		expect(Buffer.from(opensslRandBase64OneLine(), "base64")).toHaveLength(128);
		expect(Buffer.from(opensslRandBase64OneLine(missing), "base64")).toHaveLength(128);
	});

	it("warns at boot when production wraps tenant keys locally", () => {
		const config = createTestTypedConfig();
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);

		createTenantKeyManagement({
			runtime: { ...config.runtime, isProduction: true },
			encryption: config.encryption,
			tenantEncryptionMasterKey: config.tenantEncryptionMasterKey,
			tenantEncryptionPreviousMasterKeys: config.tenantEncryptionPreviousMasterKeys,
		});

		expect(warn).toHaveBeenCalledTimes(1);
	});
});

describe("request facts", () => {
	it("reads an unknown Windows version as written, and an edge location header of only spaces as none", () => {
		expect(parseUserAgent("Mozilla/5.0 (Windows NT 99.1) Firefox/115.0").osVersion).toBe("99.1");
		expect(readEdgeLocation({ "cf-ipcountry": "MY", "cf-ipcity": "   " })).toMatchObject({ country: "MY", city: undefined });
	});
});

describe("IdempotencyLedgerService", () => {
	it("answers 'in progress' when a key's row vanishes and cannot be taken on the retry either", async () => {
		const records = {
			tryAcquire: (): Promise<boolean> => Promise.resolve(false),
			find: (): Promise<null> => Promise.resolve(null),
			takeOverExpired: (): Promise<boolean> => Promise.reject(NOT_USED),
			complete: (): Promise<boolean> => Promise.reject(NOT_USED),
			release: (): Promise<boolean> => Promise.reject(NOT_USED),
		};

		await expect(new IdempotencyLedgerService(records, new InMemoryIdempotencyKeyLocks()).begin("scope", "key", "hash")).rejects.toBeInstanceOf(
			IdempotencyRequestInProgressError,
		);
	});

	it("reads a stored row without a response body", async () => {
		const prisma = new RecordingPrisma().answer("platformResourceIdempotencyRecord.findUnique", {
			requestHash: "h",
			status: "IN_PROGRESS",
			responseBody: null,
			expiresAt: 5n,
		});

		await expect(new IdempotencyRecordRepository(prisma.transactions()).find({ scope: "scope", idempotencyKey: "key" })).resolves.toStrictEqual({
			requestHash: "h",
			status: "IN_PROGRESS",
			responseBody: null,
			expiresAtEpochMs: 5,
		});
	});
});

describe("the platform wiring functions", () => {
	it("chooses the retention, messaging and tenant-source strategies from the config", () => {
		const fixed: TenantSource = { resolve: () => Promise.reject(NOT_USED) };
		const route: TenantSource = { resolve: () => Promise.reject(NOT_USED) };
		const withRedis = createTestTypedConfig({ REDIS_URL: "redis://127.0.0.1:6379" });

		expect(idempotencyRetentionModule("redis://127.0.0.1:6379")).toBe(IdempotencyRetentionQueueModule);
		expect(idempotencyRetentionModule(undefined)).toBe(IdempotencyRetentionIntervalModule);
		expect(appMessagingModule(withRedis.messaging).imports).toContain(OutboxQueueModule);
		expect(appMessagingModule(createTestTypedConfig().messaging).imports).not.toContain(OutboxQueueModule);
		expect(selectTenantSource({ mode: "single" }, fixed, route)).toBe(fixed);
		expect(selectTenantSource({ mode: "multi" }, fixed, route)).toBe(route);
	});

	it("builds the cache in process without Redis, encrypted when a key ring is set", () => {
		const bus = new CacheInvalidationBus(createTestTypedConfig(), null);

		expect(createAppCache(createTestTypedConfig({ CACHE_ENCRYPTION_KEYS: JSON.stringify({ 1: CACHE_KEY }) }), null, bus)).toBeDefined();
	});

	it("logs the shutdown signal when there is one", () => {
		const lines: string[] = [];
		const service = new GracefulShutdownService({
			info: (message: string): void => {
				lines.push(message);
			},
		});

		service.onApplicationShutdown("SIGTERM");
		service.onApplicationShutdown();

		expect(lines).toStrictEqual(["Nest shutdown hooks running (SIGTERM)…", "Nest shutdown hooks running…"]);
	});
});
