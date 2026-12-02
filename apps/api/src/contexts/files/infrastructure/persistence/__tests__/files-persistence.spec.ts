import type { Prisma } from "@prisma/client";
import { epochMs, type StorageObjectLocator } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { FILE_ID, ORG_ID, storedFile, UPLOADER_ID } from "../../../../../../e2e/support/file-lifecycle-fakes";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import { PrismaReadExecutor } from "../../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import { FileReferenceGuardRegistry } from "../../../application/ports/file-reference.port";
import { StoredFileAggregate } from "../../../domain/aggregates/stored-file.aggregate";
import { createFilesTransactionalPorts } from "../files-transactional-ports";
import { FilesScopeFactory } from "../files-scope.factory";
import { PrismaStoredFileReadRepository } from "../prisma-stored-file.read-repository";
import { PrismaStoredFileRepository } from "../prisma-stored-file.repository";
import { toStoredFileAggregate } from "../stored-file.mapper";

const NOW = epochMs(1_800_000_000_000);
const CHECKSUM = "0".repeat(64);
const PUBLIC_BASE = "https://api.test";
const LOCATOR: StorageObjectLocator = { provider: "local", container: "local-public-bucket", path: `public/${FILE_ID}.webp`, revision: null };
const MEMBER: ActorContext = {
	kind: "user",
	userId: UPLOADER_ID,
	sessionId: "session-1",
	tenantId: ORG_ID,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const ANONYMOUS: ActorContext = { kind: "anonymous", tenantId: ORG_ID, request: MEMBER.request };
const VARIANT = {
	id: "variant-1",
	fileId: FILE_ID,
	kind: "THUMBNAIL",
	mimeType: "image/webp",
	sizeBytes: 10,
	width: 64,
	height: 64,
	storageProvider: "local",
	storageContainer: "local-public-bucket",
	storageBucket: "local-public-bucket",
	storagePath: `public/${FILE_ID}-thumb.webp`,
	publicPath: `/api/v1/files/${FILE_ID}/thumb`,
	objectRevision: null,
	objectGeneration: null,
	isDeleted: false,
	deletedAt: null,
	deletedBy: null,
	createdAt: BigInt(NOW),
	createdBy: null,
	updatedAt: BigInt(NOW),
	updatedBy: null,
};

function requested(): StoredFileAggregate {
	return StoredFileAggregate.request({
		id: FILE_ID,
		category: "MERCHANT_KYB",
		visibility: "PRIVATE",
		uploadedById: UPLOADER_ID,
		tenantId: ORG_ID,
		productId: null,
		expectedChecksum: CHECKSUM,
		original: { slot: "ORIGINAL", locator: LOCATOR, publicPath: null },
		upload: { originalName: "licence.pdf", mimeType: "application/pdf", sizeBytes: 10, expectedChecksum: CHECKSUM },
	});
}

describe("PrismaStoredFileRepository", () => {
	const prisma = new RecordingPrisma();
	const files = new PrismaStoredFileRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("inserts a newly requested file, and refuses anything else or an insert that wrote nothing", async () => {
		prisma.answer("storedFile.createMany", { count: 1 }, { count: 0 });

		await files.add(requested());
		await expect(files.add(requested())).rejects.toThrow("was not inserted");
		await expect(files.add(toStoredFileAggregate(storedFile()))).rejects.toThrow("expects a newly requested file");
		expect(prisma.argsOf("storedFile.createMany")).toMatchObject([{ data: [{ id: FILE_ID, status: "PENDING", originalName: "licence.pdf", storagePath: LOCATOR.path }] }, {}]);
	});

	it("finds a live file, and locks one for deletion with its live renditions", async () => {
		prisma.answer("storedFile.findFirst", storedFile(), null, storedFile({ status: "READY", scanStatus: "CLEAN" }), null).answer("fileVariant.findMany", [VARIANT]);

		await expect(files.findLive(FILE_ID)).resolves.toMatchObject({ id: FILE_ID });
		await expect(files.findLive(FILE_ID)).resolves.toBeNull();
		await expect(files.lockForDeletion(FILE_ID)).resolves.toMatchObject({ status: "READY" });
		await expect(files.lockForDeletion(FILE_ID)).resolves.toBeNull();
		expect(prisma.sqlOf("$queryRaw").some((sql: string): boolean => sql.includes("FOR UPDATE"))).toBe(true);
	});

	it("refuses to save a file never inserted, or one with nothing to save", async () => {
		await expect(files.save(requested())).rejects.toThrow("is not persisted yet");
		await expect(files.save(toStoredFileAggregate(storedFile()))).rejects.toThrow('has no change to save ("none")');
	});

	it("claims a pending upload for its scan, with its image size when it has one", async () => {
		prisma.answer("storedFile.updateMany", { count: 1 }, { count: 0 });
		const withSize = toStoredFileAggregate(storedFile({ status: "PENDING", scanStatus: null }));
		withSize.claimForScan(UPLOADER_ID, CHECKSUM, { actualChecksum: CHECKSUM, objectRevision: "rev-1", imageWidth: 640, imageHeight: 480 });
		const withoutSize = toStoredFileAggregate(storedFile({ status: "PENDING", scanStatus: null }));
		withoutSize.claimForScan(UPLOADER_ID, CHECKSUM, { actualChecksum: CHECKSUM, objectRevision: null, imageWidth: null, imageHeight: null });

		await expect(files.save(withSize)).resolves.toBe("applied");
		await expect(files.save(withoutSize)).resolves.toBe("lost-race");
		const [sized, unsized] = prisma.argsOf("storedFile.updateMany");
		expect(sized).toMatchObject({
			where: { status: "PENDING", uploadedById: UPLOADER_ID },
			data: { status: "SCANNING", imageWidth: 640, imageHeight: 480, objectRevision: "rev-1" },
		});
		expect(unsized).not.toHaveProperty("data.imageWidth");
	});

	it("records a READY verdict with its promoted copy and renditions, and a FAILED one with nothing more", async () => {
		prisma.answer("storedFile.updateMany", { count: 1 }, { count: 1 }, { count: 0 });
		const ready = toStoredFileAggregate(storedFile());
		ready.reachVerdict(
			"READY",
			{
				scanStatus: "CLEAN",
				scannedAt: NOW,
				scanResult: "clean\u0000",
				promoted: { storagePath: LOCATOR.path, objectRevision: null, publicPath: `/api/v1/files/${FILE_ID}` },
				renditions: [{ kind: "THUMBNAIL", mimeType: "image/webp", sizeBytes: 10, width: 64, height: 64, locator: LOCATOR, publicPath: "/thumb", objectRevision: null }],
			},
			NOW,
		);
		const failed = toStoredFileAggregate(storedFile());
		failed.reachVerdict("FAILED", { scanStatus: null, scannedAt: null, scanResult: "scanner unreachable", promoted: null, renditions: [] }, NOW);
		const late = toStoredFileAggregate(storedFile());
		late.reachVerdict("FAILED", { scanStatus: null, scannedAt: null, scanResult: "late", promoted: null, renditions: [] }, NOW);

		await expect(files.save(ready)).resolves.toBe("applied");
		await expect(files.save(failed)).resolves.toBe("applied");
		await expect(files.save(late)).resolves.toBe("lost-race");
		const [readyUpdate, failedUpdate] = prisma.argsOf("storedFile.updateMany");
		expect(readyUpdate).toMatchObject({ data: { status: "READY", scanStatus: "CLEAN", scannedAt: BigInt(NOW), scanResult: "clean", publicPath: `/api/v1/files/${FILE_ID}` } });
		expect(failedUpdate).not.toHaveProperty("data.scanStatus");
		expect(failedUpdate).not.toHaveProperty("data.storagePath");
		expect(prisma.argsOf("fileVariant.upsert")).toMatchObject([
			{ where: { fileId_kind: { fileId: FILE_ID, kind: "THUMBNAIL" } }, create: { kind: "THUMBNAIL", fileId: FILE_ID } },
		]);
	});

	it("soft-deletes a file with its renditions, unless another writer got there first", async () => {
		prisma.answer("storedFile.updateMany", { count: 1 }, { count: 0 });
		const first = toStoredFileAggregate(storedFile({ status: "READY", scanStatus: "CLEAN" }));
		first.delete(UPLOADER_ID, NOW);
		const second = toStoredFileAggregate(storedFile({ status: "READY", scanStatus: "CLEAN" }));
		second.delete(UPLOADER_ID, NOW);

		await expect(files.save(first)).resolves.toBe("applied");
		await expect(files.save(second)).resolves.toBe("lost-race");
		expect(prisma.argsOf("fileVariant.updateMany")).toMatchObject([{ where: { fileId: FILE_ID, isDeleted: false }, data: { isDeleted: true, deletedBy: UPLOADER_ID } }]);
	});
});

describe("PrismaStoredFileReadRepository", () => {
	const prisma = new RecordingPrisma();
	const reads = new PrismaStoredFileReadRepository(new PrismaReadExecutor(prisma.transactions()), PUBLIC_BASE);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds a live file, and an uploader's own upload, or none", async () => {
		prisma.answer("storedFile.findFirst", storedFile(), null, storedFile(), null);

		await expect(reads.findLive(MEMBER, FILE_ID)).resolves.toMatchObject({ record: { id: FILE_ID } });
		await expect(reads.findLive(MEMBER, FILE_ID)).resolves.toBeNull();
		await expect(reads.findOwnUpload(MEMBER, FILE_ID)).resolves.toMatchObject({ record: { id: FILE_ID } });
		await expect(reads.findOwnUpload(MEMBER, FILE_ID)).resolves.toBeNull();
		await expect(reads.findOwnUpload(ANONYMOUS, FILE_ID)).resolves.toBeNull();
	});

	it("finds server-ingested content: a ready copy first, else one still awaiting its verdict, else none", async () => {
		const content = { tenantId: ORG_ID, category: "MERCHANT_KYB", originalName: "licence.pdf", checksumSha256: CHECKSUM } satisfies Parameters<
			PrismaStoredFileReadRepository["findIngestedContent"]
		>[1];
		prisma.answer("storedFile.findFirst", storedFile({ status: "READY", scanStatus: "CLEAN" }), null, storedFile(), null, null, storedFile(), null);

		await expect(reads.findIngestedContent(MEMBER, content)).resolves.toMatchObject({ record: { status: "READY" } });
		await expect(reads.findIngestedContent(MEMBER, content)).resolves.toMatchObject({ record: { status: "SCANNING" } });
		await expect(reads.findIngestedContent(MEMBER, content)).resolves.toBeNull();
		await expect(reads.findLiveForIngest(MEMBER, FILE_ID)).resolves.toMatchObject({ record: { id: FILE_ID } });
		await expect(reads.findLiveForIngest(MEMBER, FILE_ID)).resolves.toBeNull();
	});

	it("lists stale pending, stale unscanned and expired staging files", async () => {
		prisma.answer("storedFile.findMany", [storedFile()]);

		await expect(reads.listStalePending(MEMBER, 1)).resolves.toHaveLength(1);
		await reads.listStaleAwaitingVerdict(MEMBER, 1);
		await reads.listExpiredStaging(MEMBER, "MERCHANT_KYB", 1);
		const [pending, awaiting, expired] = prisma.argsOf("storedFile.findMany");
		expect(pending).toMatchObject({ where: { status: { in: ["PENDING"] } } });
		expect(pending).not.toHaveProperty("where.category");
		expect(awaiting).toMatchObject({ where: { status: { in: ["SCANNING", "PROCESSING"] } } });
		expect(expired).toMatchObject({ where: { status: { in: ["READY"] }, category: "MERCHANT_KYB" } });
	});
});

describe("files' transactional ports and scope", () => {
	it("locks the bindable files in the asked order, skipping missing ones and unknown types, and locks nothing for none", async () => {
		const prisma = new RecordingPrisma();
		const row = {
			id: FILE_ID,
			category: "MERCHANT_KYB",
			status: "READY",
			tenantId: ORG_ID,
			uploadedById: UPLOADER_ID,
			originalName: "licence.pdf",
			mimeType: "application/pdf",
		};
		prisma.answer("storedFile.findMany", [row, { ...row, id: "other", mimeType: "text/x-shellscript" }]);
		const references = createFilesTransactionalPorts(prisma.client).fileReferences;

		await expect(references.lockForBinding({ category: "MERCHANT_KYB", tenantId: null, uploadedById: null, fileIds: [] })).resolves.toStrictEqual([]);
		await expect(
			references.lockForBinding({ category: "MERCHANT_KYB", tenantId: ORG_ID, uploadedById: UPLOADER_ID, fileIds: ["missing", FILE_ID, "other"] }),
		).resolves.toStrictEqual([row]);
		await references.lockForBinding({ category: "MERCHANT_KYB", tenantId: null, uploadedById: null, fileIds: [FILE_ID] });
		const [scoped, unscoped] = prisma.argsOf("storedFile.findMany");
		expect(scoped).toMatchObject({ where: { tenantId: ORG_ID, uploadedById: UPLOADER_ID } });
		expect(unscoped).not.toHaveProperty("where.tenantId");
	});

	it("builds the files scope, asking the registered guards whether a file may go", async () => {
		const events = new TransactionalEventCollector();
		const scope = new FilesScopeFactory(new FileReferenceGuardRegistry<Prisma.TransactionClient>()).create(new RecordingPrisma().client, events);

		await expect(scope.references.blockDelete({ fileId: FILE_ID, category: "MERCHANT_KYB", tenantId: ORG_ID })).resolves.toBeNull();
		expect(scope.storedFiles).toBeInstanceOf(PrismaStoredFileRepository);
		expect(scope.events).toBe(events);
	});
});
