// ============================================
// prisma/seed/files.ts — file lifecycle demo data (development scenario)
// ============================================
// Every row is produced the way the application produces it (FileService /
// FileFinalizationService / StoredFileRepository) — see stored-file-seed-writer.ts
// for how bytes, scan status and public URLs are written;
//   - Brew & Bean KL completed onboarding through its invite and submitted KYB
//     evidence twice: the first submission was retired (is_active = false) by
//     the second, and the second consumed the invite's document window
//     (`documentsSubmittedAt`). Submitted evidence is retained, never deleted.
// Idempotent: every row is upserted on a stable key; a re-run converges.

import type { Prisma } from "@prisma/client";
import { PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";
import { DAY_MS, getFileCategoryPolicy } from "@workspace/shared";
import sharp from "sharp";

import { sha256Hex } from "../../src/platform/infrastructure/crypto/sha256";
import { buildStagingPath } from "../../src/platform/infrastructure/storage/utils/file-path.util";
import { prisma } from "./client";
import { uuid } from "./seed-uuid";
import { sha256BytesHex } from "./helpers";
import { TENANT_SEED_IDS } from "./tenants";
import { buildProductSeedId } from "./products";
import { requireRow } from "./require-row";
import { createSeedFileWriter, type SeedFileWriter, type SeedObject } from "./stored-file-seed-writer";

const NAMESPACE = "file-seed";
const MS_PER_HOUR = 60 * 60 * 1000;

export const FILE_SEED_IDS = Object.freeze({
	klOnboardingInvitation: uuid.uuidFor(NAMESPACE, "kl-onboarding-invitation"),
	klKybFirstScan: uuid.uuidFor(NAMESPACE, "kl-kyb-ssm-scan-first-submission"),
	klKybFirstSubmission: uuid.uuidFor(NAMESPACE, "kl-kyb-submission-1"),
	klKybFirstLink: uuid.uuidFor(NAMESPACE, "kl-kyb-link-1"),
	klKybLicence: uuid.uuidFor(NAMESPACE, "kl-kyb-business-licence"),
	klKybSecondSubmission: uuid.uuidFor(NAMESPACE, "kl-kyb-submission-2"),
	klKybSecondLink: uuid.uuidFor(NAMESPACE, "kl-kyb-link-2"),
	productImage: uuid.uuidFor(NAMESPACE, "product-001-image"),
	productImageRow: uuid.uuidFor(NAMESPACE, "product-001-image-row"),
	deletedProductImage: uuid.uuidFor(NAMESPACE, "product-001-deleted-image"),
	deletedProductImageRow: uuid.uuidFor(NAMESPACE, "product-001-deleted-image-row"),
	deletedAvatar: uuid.uuidFor(NAMESPACE, "kl-owner-deleted-avatar"),
	deletedAvatarRow: uuid.uuidFor(NAMESPACE, "kl-owner-deleted-avatar-row"),
	deletedLogo: uuid.uuidFor(NAMESPACE, "kl-deleted-logo"),
	deletedLogoAsset: uuid.uuidFor(NAMESPACE, "kl-deleted-logo-asset"),
	klBanner: uuid.uuidFor(NAMESPACE, "kl-store-banner"),
	klBannerAsset: uuid.uuidFor(NAMESPACE, "kl-store-banner-asset"),
	githubCommentImage: uuid.uuidFor(NAMESPACE, "admin-github-comment-image"),
	platformBroadcastImage: uuid.uuidFor(NAMESPACE, "admin-platform-broadcast-image"),
	abandonedUpload: uuid.uuidFor(NAMESPACE, "kl-abandoned-banner-upload"),
	awaitingScanUpload: uuid.uuidFor(NAMESPACE, "kl-kyb-awaiting-external-scan"),
	processingUpload: uuid.uuidFor(NAMESPACE, "kl-kyb-in-processing-worker"),
	failedUpload: uuid.uuidFor(NAMESPACE, "admin-failed-kanban-upload"),
	quarantinedUpload: uuid.uuidFor(NAMESPACE, "admin-quarantined-kanban-upload"),
});

/** The scanner's answer recorded on the seeded quarantined upload (the EICAR test signature: harmless by design). */
const QUARANTINE_SCAN_RESULT = "clamav: Eicar-Test-Signature FOUND";
/** Why the seeded failed upload failed: the reason `failScan` records when the bytes never arrived. */
const FAILED_SCAN_RESULT = "Uploaded object not found at its staging path after every retry";

/** Smallest well-formed documents whose magic bytes match their declared type. */
export const PDF_BYTES: Buffer = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n", "latin1");
export const PNG_BYTES: Buffer = Buffer.from(
	"89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
	"hex",
);

/** Side of the seeded avatar and logo: square and above the 256 px minimum of their image rules. */
const SEED_SQUARE_IMAGE_SIDE = 512;

/** A plain square PNG that meets the avatar and logo rules, so it is checked and rendered like an upload. */
function squareImagePng(): Promise<Buffer> {
	return sharp({ create: { width: SEED_SQUARE_IMAGE_SIDE, height: SEED_SQUARE_IMAGE_SIDE, channels: 3, background: { r: 0, g: 122, b: 77 } } })
		.png()
		.toBuffer();
}

function daysAgo(days: number): bigint {
	return BigInt(Date.now() - days * DAY_MS);
}

export interface FileSeedSummary {
	readonly files: number;
	readonly provider: string;
}

export async function seedFileLifecycle(): Promise<FileSeedSummary> {
	const { provider, container, uploadSeedObject, locatorFor, seedReadyFile, deleteFile } = createSeedFileWriter();
	const squarePng = await squareImagePng();

	const klOwnerMembership = requireRow(
		(await prisma.membership.findUnique({ where: { id: TENANT_SEED_IDS.klOwnerMembership }, include: { user: true } })) ?? undefined,
		"Brew & Bean KL owner membership",
	);
	const klOwner = klOwnerMembership.user;
	const klTenantId = TENANT_SEED_IDS.klTenant;
	// Demo Product 001 (product seed ids are 1-based).
	const productId = buildProductSeedId(1);
	const admin = requireRow(
		(await prisma.user.findUnique({ where: { email: PLATFORM_ACCOUNTS.admin.email, isDeleted: false } })) ?? undefined,
		`user ${PLATFORM_ACCOUNTS.admin.email}`,
	);

	// ── Onboarding: invite accepted, KYB evidence submitted twice (window consumed by the second), review approved ──
	const acceptedAt = daysAgo(20);
	const invitation = {
		id: FILE_SEED_IDS.klOnboardingInvitation,
		tenantId: klTenantId,
		email: klOwner.email,
		// The plaintext token is never stored and is not needed again: the invite is used up.
		tokenHash: sha256Hex(`seed_invite_token_kl_onboarding_${FILE_SEED_IDS.klOnboardingInvitation}`),
		kind: "PLATFORM_ONBOARDING",
		intendedRole: "OWNER",
		locationScopeType: "ALL_LOCATIONS",
		status: "ACCEPTED",
		createdByAdminId: admin.id,
		acceptedByUserId: klOwner.id,
		acceptedAt,
		documentsSubmittedAt: acceptedAt + BigInt(2 * MS_PER_HOUR),
		expiresAt: acceptedAt + BigInt(5 * DAY_MS),
		createdAt: daysAgo(22),
		updatedAt: acceptedAt + BigInt(2 * MS_PER_HOUR),
	} satisfies Prisma.TenantInvitationUncheckedCreateInput;
	await prisma.tenantInvitation.upsert({ where: { tokenHash: invitation.tokenHash }, create: invitation, update: invitation });

	const kybObject = (id: string, fileName: string, uploadedDaysAgo: number): SeedObject => ({
		id,
		category: "MERCHANT_KYB",
		ownerId: klTenantId,
		fileName,
		mimeType: "application/pdf",
		bytes: PDF_BYTES,
		uploadedById: klOwner.id,
		tenantId: klTenantId,
		uploadedDaysAgo,
	});
	await seedReadyFile(kybObject(FILE_SEED_IDS.klKybFirstScan, "brew-bean-ssm-certificate-scan.pdf", 21));
	await seedReadyFile(kybObject(FILE_SEED_IDS.klKybLicence, "brew-bean-business-licence.pdf", 20));
	// Submission 1 was retired (kept as review history) when submission 2 replaced it.
	const firstLink = {
		id: FILE_SEED_IDS.klKybFirstLink,
		tenantId: klTenantId,
		fileId: FILE_SEED_IDS.klKybFirstScan,
		submissionId: FILE_SEED_IDS.klKybFirstSubmission,
		isActive: false,
	};
	const secondLink = {
		id: FILE_SEED_IDS.klKybSecondLink,
		tenantId: klTenantId,
		fileId: FILE_SEED_IDS.klKybLicence,
		submissionId: FILE_SEED_IDS.klKybSecondSubmission,
		isActive: true,
	};
	for (const link of [firstLink, secondLink]) {
		await prisma.tenantKybFile.upsert({ where: { id: link.id }, create: link, update: link });
	}

	// ── Product gallery: a live primary image, and a second image the admin deleted ──
	const productObject = (id: string, fileName: string, uploadedDaysAgo: number): SeedObject => ({
		id,
		category: "PRODUCT_IMAGE",
		ownerId: productId,
		fileName,
		mimeType: "image/png",
		bytes: PNG_BYTES,
		uploadedById: admin.id,
		tenantId: null,
		uploadedDaysAgo,
	});
	await seedReadyFile(productObject(FILE_SEED_IDS.productImage, "demo-product-001.png", 10));
	const primaryImage = {
		id: FILE_SEED_IDS.productImageRow,
		productId,
		fileId: FILE_SEED_IDS.productImage,
		sortOrder: 0,
		isPrimary: true,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
	};
	await prisma.productImage.upsert({ where: { id: primaryImage.id }, create: primaryImage, update: primaryImage });
	const deletedProductImage = await seedReadyFile(productObject(FILE_SEED_IDS.deletedProductImage, "demo-product-001-alt.png", 9));
	const secondImage = {
		id: FILE_SEED_IDS.deletedProductImageRow,
		productId,
		fileId: FILE_SEED_IDS.deletedProductImage,
		sortOrder: 1,
		isPrimary: false,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
	};
	await prisma.productImage.upsert({ where: { id: secondImage.id }, create: secondImage, update: secondImage });
	await deleteFile(FILE_SEED_IDS.deletedProductImage, deletedProductImage, admin.id, 4);

	// ── Deleted by their owner: an avatar (with its renditions) and a store logo ──
	const avatar = await seedReadyFile({
		id: FILE_SEED_IDS.deletedAvatar,
		category: "USER_AVATAR",
		ownerId: klOwner.id,
		fileName: "old-avatar.png",
		mimeType: "image/png",
		bytes: squarePng,
		uploadedById: klOwner.id,
		tenantId: null,
		uploadedDaysAgo: 15,
	});
	const avatarRow = { id: FILE_SEED_IDS.deletedAvatarRow, userId: klOwner.id, fileId: FILE_SEED_IDS.deletedAvatar, isDeleted: false, deletedAt: null, deletedBy: null };
	await prisma.userAvatar.upsert({ where: { userId: klOwner.id }, create: avatarRow, update: avatarRow });
	await deleteFile(FILE_SEED_IDS.deletedAvatar, avatar, klOwner.id, 3);

	const logo = await seedReadyFile({
		id: FILE_SEED_IDS.deletedLogo,
		category: "STORE_LOGO",
		ownerId: klTenantId,
		fileName: "old-logo.png",
		mimeType: "image/png",
		bytes: squarePng,
		uploadedById: klOwner.id,
		tenantId: klTenantId,
		uploadedDaysAgo: 15,
	});
	const logoAsset = {
		id: FILE_SEED_IDS.deletedLogoAsset,
		tenantId: klTenantId,
		assetType: "LOGO",
		fileId: FILE_SEED_IDS.deletedLogo,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
	} satisfies Prisma.TenantAssetUncheckedCreateInput;
	await prisma.tenantAsset.upsert({
		where: { tenantId_assetType: { tenantId: klTenantId, assetType: "LOGO" } },
		create: logoAsset,
		update: logoAsset,
	});
	await deleteFile(FILE_SEED_IDS.deletedLogo, logo, klOwner.id, 3);

	// ── Every remaining category: the KL store banner (live asset), a picture staged for a GitHub comment, a platform notice image ──
	await seedReadyFile({ ...imageObject(FILE_SEED_IDS.klBanner, "STORE_BANNER", klTenantId, "brew-bean-banner.png", klOwner.id), tenantId: klTenantId, bytes: squarePng });
	const bannerAsset = {
		id: FILE_SEED_IDS.klBannerAsset,
		tenantId: klTenantId,
		assetType: "BANNER",
		fileId: FILE_SEED_IDS.klBanner,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
	} satisfies Prisma.TenantAssetUncheckedCreateInput;
	await prisma.tenantAsset.upsert({ where: { tenantId_assetType: { tenantId: klTenantId, assetType: "BANNER" } }, create: bannerAsset, update: bannerAsset });
	await seedReadyFile(imageObject(FILE_SEED_IDS.githubCommentImage, "GITHUB_COMMENT_IMAGE", admin.id, "release-screenshot.png", admin.id));
	await seedReadyFile(imageObject(FILE_SEED_IDS.platformBroadcastImage, "PLATFORM_BROADCAST_IMAGE", admin.id, "maintenance-notice.png", admin.id));

	// ── Uploads that never became READY, in the states the upload pipeline leaves them ──
	const pipeline = createPipelineFileWriter({ provider, container, uploadSeedObject, locatorFor });
	// Asked for an upload URL, never sent the bytes: PENDING until the staging sweep expires it.
	await pipeline.seed(
		{
			id: FILE_SEED_IDS.abandonedUpload,
			category: "STORE_BANNER",
			ownerId: klTenantId,
			fileName: "banner-draft.png",
			mimeType: "image/png",
			bytes: PNG_BYTES,
			uploadedById: klOwner.id,
			tenantId: klTenantId,
			uploadedDaysAgo: 0,
		},
		{ state: "PENDING" },
	);
	// Bytes arrived; an external scanner is still deciding (`claimed-for-scan`).
	await pipeline.seed(kybObject(FILE_SEED_IDS.awaitingScanUpload, "brew-bean-bank-statement.pdf", 0), { state: "SCANNING" });
	// Picked up by the external processing worker, verdict not yet reported.
	await pipeline.seed(kybObject(FILE_SEED_IDS.processingUpload, "brew-bean-utility-bill.pdf", 0), { state: "PROCESSING" });
	// No verdict could be obtained: FAILED, the staging object removed, never made CLEAN (`failScan`).
	await pipeline.seed(
		{
			id: FILE_SEED_IDS.failedUpload,
			category: "KANBAN_TASK_ATTACHMENT",
			ownerId: admin.id,
			fileName: "incident-notes.pdf",
			mimeType: "application/pdf",
			bytes: PDF_BYTES,
			uploadedById: admin.id,
			tenantId: null,
			uploadedDaysAgo: 2,
		},
		{ state: "FAILED", scanResult: FAILED_SCAN_RESULT },
	);
	// The scanner found a signature: QUARANTINED + INFECTED, the bytes removed, the verdict kept (`quarantine`).
	await pipeline.seed(
		{
			id: FILE_SEED_IDS.quarantinedUpload,
			category: "KANBAN_TASK_ATTACHMENT",
			ownerId: admin.id,
			fileName: "invoice.pdf",
			mimeType: "application/pdf",
			bytes: PDF_BYTES,
			uploadedById: admin.id,
			tenantId: null,
			uploadedDaysAgo: 1,
		},
		{ state: "QUARANTINED", scanResult: QUARANTINE_SCAN_RESULT },
	);

	const files = await prisma.storedFile.count({ where: { id: { in: Object.values(FILE_SEED_IDS) } } });
	return { files, provider };
}

/** A small PNG upload of `category`, owned by `ownerId` (no pixel rules: any size). */
function imageObject(id: string, category: SeedObject["category"], ownerId: string, fileName: string, uploadedById: string): SeedObject {
	return { id, category, ownerId, fileName, mimeType: "image/png", bytes: PNG_BYTES, uploadedById, tenantId: null, uploadedDaysAgo: 1 };
}

/** The state an unfinished upload is seeded in, with what the pipeline records for it. */
type PipelineState =
	| { readonly state: "PENDING" }
	| { readonly state: "SCANNING" }
	| { readonly state: "PROCESSING" }
	| { readonly state: "FAILED"; readonly scanResult: string }
	| { readonly state: "QUARANTINED"; readonly scanResult: string };

/**
 * Writes uploads that never reached READY, exactly as the upload pipeline leaves them: the row at its STAGING path
 * (`prepareFileUpload`), bytes present only while a verdict is pending (SCANNING), removed after FAILED or QUARANTINED.
 *
 * **How to use:** `createPipelineFileWriter(writerParts).seed(object, { state: "SCANNING" })`.
 * **Where to use:** the file lifecycle seed, for the in-flight and rejected upload states.
 * **Design:** SRP — one job (non-READY rows); DIP — storage comes from the configured seed writer's parts, so the
 * provider and container match every other seeded file; the state union keeps each state's facts together (OCP).
 */
function createPipelineFileWriter(parts: Pick<SeedFileWriter, "provider" | "container" | "uploadSeedObject" | "locatorFor">): {
	seed: (object: SeedObject, pipelineState: PipelineState) => Promise<void>;
} {
	const seed = async (object: SeedObject, pipelineState: PipelineState): Promise<void> => {
		const storagePath = buildStagingPath({ category: object.category, ownerId: object.ownerId, fileId: object.id, fileName: object.fileName, mimeType: object.mimeType });
		const uploadedAt = daysAgo(object.uploadedDaysAgo);
		const checksum = sha256BytesHex(object.bytes);
		const base = {
			id: object.id,
			category: object.category,
			visibility: getFileCategoryPolicy(object.category).visibility,
			originalName: object.fileName,
			mimeType: object.mimeType,
			sizeBytes: object.bytes.length,
			expectedChecksum: checksum,
			storageProvider: parts.provider,
			storageContainer: parts.container,
			storageBucket: parts.container,
			storagePath,
			uploadedById: object.uploadedById,
			tenantId: object.tenantId,
			productId: null,
			createdAt: uploadedAt,
			updatedAt: uploadedAt,
			isDeleted: false,
			deletedAt: null,
			deletedBy: null,
		} satisfies Prisma.StoredFileUncheckedCreateInput;
		const row = await pipelineRow(parts, object, base, pipelineState, checksum);
		await prisma.storedFile.upsert({ where: { id: object.id }, create: row, update: row });
	};
	return { seed };
}

/** The columns each pipeline state adds to the requested row; SCANNING is the only state whose bytes are stored. */
async function pipelineRow(
	parts: Pick<SeedFileWriter, "uploadSeedObject" | "locatorFor">,
	object: SeedObject,
	// `updatedAt` is required here: a quarantine verdict is stamped with it.
	base: Prisma.StoredFileUncheckedCreateInput & { readonly updatedAt: bigint | number },
	pipelineState: PipelineState,
	checksum: string,
): Promise<Prisma.StoredFileUncheckedCreateInput> {
	switch (pipelineState.state) {
		case "PENDING":
			return { ...base, status: "PENDING", actualChecksum: null, scanStatus: null, scannedAt: null, scanResult: null };
		case "SCANNING":
		case "PROCESSING": {
			// Both await a verdict (`AWAITING_VERDICT_STATUSES`): the bytes sit at the staging path until it arrives.
			const uploaded = await parts.uploadSeedObject({ locator: parts.locatorFor(base.storagePath), buffer: object.bytes, mimeType: object.mimeType });
			return {
				...base,
				status: pipelineState.state,
				scanStatus: "SCANNING",
				actualChecksum: checksum,
				objectRevision: uploaded.revision,
				objectGeneration: uploaded.revision,
				scannedAt: null,
				scanResult: null,
			};
		}
		case "FAILED":
			return { ...base, status: "FAILED", actualChecksum: null, scanStatus: null, scannedAt: null, scanResult: pipelineState.scanResult };
		case "QUARANTINED":
			return { ...base, status: "QUARANTINED", actualChecksum: checksum, scanStatus: "INFECTED", scannedAt: base.updatedAt, scanResult: pipelineState.scanResult };
	}
}
