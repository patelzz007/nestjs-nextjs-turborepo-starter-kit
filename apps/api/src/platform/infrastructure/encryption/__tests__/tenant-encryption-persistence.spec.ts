import type { TenantEncryptionKey } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { createTenantAuditPort } from "../../../../contexts/tenancy/public-api";
import { RequestContextService } from "../../context/request-context";
import { LIVE_ROW_FIELDS } from "../../persistence/__tests__/base-row-fields";
import { formatGcmEnvelope, gcmEncrypt, GcmEnvelopeError } from "../aes-256-gcm";
import { LEGACY_PILOT_KEK_ID, LocalDevelopmentKeyManagementService } from "../kms/local-development-key-management.service";
import { TenantKekUnavailableError, type TenantKeyManagementPort, type WrappedDataKey } from "../kms/tenant-key-management.port";
import { TenantEncryptionKeyRepository } from "../tenant-encryption-key.repository";
import { REWRAP_PAGE_SIZE, TenantEncryptionService, TenantKeyMaintenanceActorError, TenantKeyNotFoundError } from "../tenant-encryption.service";
import {
	composeTenantKeyRewrap,
	composeTenantKeyRewrapFromEnvironment,
	formatRewrapSummary,
	parseTenantKeyRewrapArgs,
	REWRAP_EXIT_CODES,
	runTenantKeyRewrap,
	type TenantKeyRewrapRuntime,
} from "../tenant-key-rewrap.command";

const TENANT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACTOR = "11111111-1111-4111-8111-111111111111";
const CURRENT_KEK = "kek/2";
const RETIRED_KEK = "kek/1";
const UNREADABLE_KEK = "kek/0";
const KEK_MATERIAL = Buffer.alloc(32, 1);

function keyRow(id: string, kmsKeyId: string, keyVersion = 1): TenantEncryptionKey {
	return {
		...LIVE_ROW_FIELDS,
		id,
		tenantId: TENANT,
		keyVersion,
		wrappedKey: `wrapped-${id}`,
		kmsKeyId,
		status: "ACTIVE",
		rotatedAt: null,
		createdAt: BigInt(0),
		updatedAt: BigInt(0),
	};
}

/** A provider whose current KEK is `kek/2`, and which can no longer unwrap anything wrapped by `kek/0`. */
const kms: TenantKeyManagementPort = {
	currentKeyId: (): string => CURRENT_KEK,
	wrapDataKey: (): Promise<WrappedDataKey> => Promise.resolve({ kmsKeyId: CURRENT_KEK, wrappedKey: "rewrapped" }),
	unwrapDataKey: (wrapped: WrappedDataKey): Promise<Buffer> =>
		wrapped.kmsKeyId === UNREADABLE_KEK ? Promise.reject(new TenantKekUnavailableError(UNREADABLE_KEK)) : Promise.resolve(Buffer.alloc(32)),
};

let prisma: RecordingPrisma;
let requestContext: RequestContextService;
let encryption: TenantEncryptionService;

beforeEach(() => {
	prisma = new RecordingPrisma();
	requestContext = new RequestContextService();
	encryption = new TenantEncryptionService(prisma.transactions(), new TenantEncryptionKeyRepository(), createTenantAuditPort(), requestContext, kms);
});

describe("TenantEncryptionService over the key table", () => {
	it("returns the tenant's active key version without creating another", async () => {
		prisma.answer("tenantEncryptionKey.findFirst", keyRow("key-1", CURRENT_KEK, 3));

		await expect(encryption.ensureTenantKey(TENANT, ACTOR)).resolves.toBe(3);

		expect(prisma.argsOf("tenantEncryptionKey.findFirst")).toStrictEqual([{ where: { tenantId: TENANT, status: "ACTIVE" }, orderBy: { keyVersion: "desc" } }]);
		expect(prisma.callsTo("tenantEncryptionKey.createMany")).toHaveLength(0);
	});

	it("names the key it could not read back when no active key exists after the insert", async () => {
		const failure = encryption.ensureTenantKey(TENANT, ACTOR);

		await expect(failure).rejects.toThrow(TenantKeyNotFoundError);
		await expect(failure).rejects.toThrow(`Tenant encryption key not found: tenant ${TENANT} v1`);
		expect(prisma.argsOf("tenantEncryptionKey.createMany")).toStrictEqual([
			{ data: [{ tenantId: TENANT, keyVersion: 1, wrappedKey: "rewrapped", kmsKeyId: CURRENT_KEK, status: "ACTIVE" }], skipDuplicates: true },
		]);
	});

	it("re-wraps page after page until a short page, auditing each swap under the request's correlation id and reporting a key it cannot unwrap", async () => {
		const fullPage = Array.from({ length: REWRAP_PAGE_SIZE }, (_unused: undefined, index: number): TenantEncryptionKey => keyRow(`key-${String(index)}`, RETIRED_KEK));
		const lastOfFullPage = `key-${String(REWRAP_PAGE_SIZE - 1)}`;
		prisma.answer("user.findFirst", { id: ACTOR });
		prisma.answer("tenantEncryptionKey.findMany", fullPage, [keyRow("broken", UNREADABLE_KEK)]);
		prisma.answer("tenantEncryptionKey.updateMany", { count: 1 });

		const summary = await requestContext.run({ correlationId: "corr-9", ip: undefined, userAgent: undefined, edgeLocation: undefined }, () =>
			encryption.rewrapToCurrentKek(ACTOR),
		);

		expect(summary).toStrictEqual({
			targetKmsKeyId: CURRENT_KEK,
			rewrapped: REWRAP_PAGE_SIZE,
			concurrentlyUpdated: 0,
			failures: [
				{ tenantKeyId: "broken", tenantId: TENANT, kmsKeyId: UNREADABLE_KEK, reason: `Tenant key-encryption key ${UNREADABLE_KEK} is not available to this provider` },
			],
		});
		expect(prisma.argsOf("user.findFirst")).toStrictEqual([{ where: { id: ACTOR, isSuperAdmin: true, isActive: true, isDeleted: false }, select: { id: true } }]);
		expect(prisma.argsOf("tenantEncryptionKey.findMany")).toStrictEqual([
			{ where: { kmsKeyId: { not: CURRENT_KEK } }, orderBy: { id: "asc" }, take: REWRAP_PAGE_SIZE },
			{ where: { kmsKeyId: { not: CURRENT_KEK }, id: { gt: lastOfFullPage } }, orderBy: { id: "asc" }, take: REWRAP_PAGE_SIZE },
		]);
		const [firstSwap] = prisma.argsOf("tenantEncryptionKey.updateMany");
		expect(firstSwap).toMatchObject({
			where: { id: "key-0", kmsKeyId: RETIRED_KEK, wrappedKey: "wrapped-key-0" },
			data: { kmsKeyId: CURRENT_KEK, wrappedKey: "rewrapped" },
		});
		const audits = prisma.argsOf("tenantAuditLog.create");
		expect(audits).toHaveLength(REWRAP_PAGE_SIZE);
		const [firstAudit] = audits;
		expect(firstAudit).toMatchObject({ data: { tenantId: TENANT, actorUserId: ACTOR, correlationId: "corr-9" } });
	});

	it("refuses re-wrap for anyone who is not an active SuperAdmin", async () => {
		await expect(encryption.rewrapToCurrentKek(ACTOR)).rejects.toThrow(TenantKeyMaintenanceActorError);
		expect(prisma.callsTo("tenantEncryptionKey.findMany")).toHaveLength(0);
	});

	it("reads one key version by the tenant and version unique key", async () => {
		const row = keyRow("key-2", CURRENT_KEK, 2);
		prisma.answer("tenantEncryptionKey.findUnique", row);

		await expect(new TenantEncryptionKeyRepository().findKey(TENANT, 2, prisma.client)).resolves.toStrictEqual(row);

		expect(prisma.argsOf("tenantEncryptionKey.findUnique")).toStrictEqual([{ where: { tenantId_keyVersion: { tenantId: TENANT, keyVersion: 2 } } }]);
	});
});

describe("LocalDevelopmentKeyManagementService", () => {
	const local = new LocalDevelopmentKeyManagementService(1, KEK_MATERIAL, new Map());

	it("names a key id it never issued as unavailable", async () => {
		const wrapped = await local.wrapDataKey(randomBytes(32));

		await expect(local.unwrapDataKey({ ...wrapped, kmsKeyId: "aws-kms/alias" })).rejects.toThrow(TenantKekUnavailableError);
	});

	it("rejects a legacy pilot key that authenticates under neither candidate KEK", async () => {
		const wrappedKey = formatGcmEnvelope(gcmEncrypt(randomBytes(32), randomBytes(32)));

		await expect(local.unwrapDataKey({ kmsKeyId: LEGACY_PILOT_KEK_ID, wrappedKey })).rejects.toThrow(GcmEnvelopeError);
	});
});

describe("the tenant key re-wrap command", () => {
	const summary = {
		targetKmsKeyId: CURRENT_KEK,
		rewrapped: 2,
		concurrentlyUpdated: 1,
		failures: [{ tenantKeyId: "broken", tenantId: TENANT, kmsKeyId: UNREADABLE_KEK, reason: "KEK retired" }],
	};

	it("reads the actor from either flag form and refuses anything that is not a uuid", () => {
		expect(parseTenantKeyRewrapArgs(["--actor-user-id", ACTOR]).data).toStrictEqual({ actorUserId: ACTOR });
		expect(parseTenantKeyRewrapArgs([`--actor-user-id=${ACTOR}`]).data).toStrictEqual({ actorUserId: ACTOR });
		expect(parseTenantKeyRewrapArgs(["--actor-user-id", "nobody"]).success).toBe(false);
		expect(parseTenantKeyRewrapArgs([]).success).toBe(false);
	});

	it("prints usage and exits 64 without opening a connection when the actor is missing", async () => {
		const lines: string[] = [];
		const compose = vi.fn<() => TenantKeyRewrapRuntime>();

		await expect(runTenantKeyRewrap([], (line: string): void => void lines.push(line), compose)).resolves.toBe(REWRAP_EXIT_CODES.usage);

		expect(compose).not.toHaveBeenCalled();
		const [usage] = lines;
		expect(usage).toMatch(/^Usage: --actor-user-id <superadmin user id>\n/u);
	});

	it("prints the summary, exits 1 when a key failed and 0 otherwise, and always closes the connection", async () => {
		const lines: string[] = [];
		const closed: string[] = [];
		const runtime = (failures: typeof summary.failures): TenantKeyRewrapRuntime => ({
			service: { rewrapToCurrentKek: (): Promise<typeof summary> => Promise.resolve({ ...summary, failures }) },
			close: (): Promise<void> => {
				closed.push("closed");
				return Promise.resolve();
			},
		});
		const log = (line: string): void => void lines.push(line);

		await expect(runTenantKeyRewrap(["--actor-user-id", ACTOR], log, () => runtime(summary.failures))).resolves.toBe(REWRAP_EXIT_CODES.keysFailed);
		await expect(runTenantKeyRewrap(["--actor-user-id", ACTOR], log, () => runtime([]))).resolves.toBe(REWRAP_EXIT_CODES.success);

		expect(lines).toStrictEqual([formatRewrapSummary(summary), formatRewrapSummary({ ...summary, failures: [] })]);
		expect(closed).toStrictEqual(["closed", "closed"]);
		expect(formatRewrapSummary(summary)).toBe(
			[
				`Target KEK: ${CURRENT_KEK}`,
				"Re-wrapped: 2",
				"Already updated concurrently: 1",
				"Failed: 1",
				`  - key broken (tenant ${TENANT}, ${UNREADABLE_KEK}): KEK retired`,
			].join("\n"),
		);
	});

	it("composes the encryption service over its own client, from a given configuration or the environment's", async () => {
		const fromConfig = composeTenantKeyRewrap(createTestTypedConfig());
		const fromEnvironment = composeTenantKeyRewrapFromEnvironment();

		expect(fromConfig.service).toBeInstanceOf(TenantEncryptionService);
		expect(fromEnvironment.service).toBeInstanceOf(TenantEncryptionService);
		await expect(fromConfig.close()).resolves.toBeUndefined();
		await expect(fromEnvironment.close()).resolves.toBeUndefined();
	});
});
