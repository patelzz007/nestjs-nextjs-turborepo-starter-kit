import { getFileCategoryPolicy, type FileUploadRequest, type FileCategory, type FileCategoryPolicy } from "@workspace/shared";

import { FileMimeTypeNotAllowedError, FileOwnerUnresolvedError, FileTooLargeError, FileUploadForbiddenError } from "../errors/files.errors";

/** The columns that decide which resource namespaces a file's object keys. */
export interface FileOwnerFields {
	readonly category: FileCategory;
	readonly productId: string | null;
	readonly tenantId: string | null;
	readonly userId: string | null;
}

/** Categories whose files belong to a person (their avatar, the pictures they attach to GitHub comments, their kanban task attachments), not to a tenant. */
const USER_OWNED_CATEGORIES: ReadonlySet<FileCategory> = new Set<FileCategory>([
	"USER_AVATAR",
	"GITHUB_COMMENT_IMAGE",
	"KANBAN_TASK_ATTACHMENT",
	"PLATFORM_BROADCAST_IMAGE",
	"NOTIFICATION_DOCUMENT",
]);

/**
 * The category rules every upload request must meet before a row or a ticket
 * exists: size and MIME type from the shared `FILE_CATEGORY_POLICIES` (the same
 * table the browser checks for UX — this is the authoritative check).
 * Who may upload is decided by the category owner's access rule, not here.
 */
export function assertUploadWithinCategoryPolicy(input: Pick<FileUploadRequest, "category" | "sizeBytes" | "mimeType">): FileCategoryPolicy {
	const policy = getFileCategoryPolicy(input.category);
	if (input.sizeBytes > policy.maxBytes) {
		throw new FileTooLargeError();
	}
	if (!policy.allowedMimeTypes.includes(input.mimeType)) {
		throw new FileMimeTypeNotAllowedError();
	}
	return policy;
}

/** The resource that owns the file (product, tenant, or user), or `null` when the row does not name it (a product image without its product). */
export function fileOwnerIdOf(fields: FileOwnerFields): string | null {
	return fields.category === "PRODUCT_IMAGE" ? fields.productId : USER_OWNED_CATEGORIES.has(fields.category) ? fields.userId : fields.tenantId;
}

/** Object keys are namespaced by the resource that owns the file: product, tenant, or user. */
export function resolveFileOwnerId(fields: FileOwnerFields): string {
	const owner = fileOwnerIdOf(fields);
	if (owner === null) {
		throw new FileOwnerUnresolvedError(fields.category);
	}
	return owner;
}

/** Owner namespace of a new upload request. */
export function resolveUploadOwnerId(input: Pick<FileUploadRequest, "category" | "productId" | "tenantId" | "userId">): string {
	return resolveFileOwnerId({
		category: input.category,
		productId: input.productId ?? null,
		tenantId: input.tenantId ?? null,
		userId: input.userId ?? null,
	});
}

/** A person-owned upload (avatar, GitHub comment picture, kanban task attachment) may only be requested by that person. */
export function isOwnPersonalUpload(actorUserId: string, input: Pick<FileUploadRequest, "userId">): boolean {
	return input.userId === actorUserId;
}

/**
 * An avatar is always the uploader's own — whoever asks, a platform SuperAdmin
 * included (the object key and the binding both follow the uploader).
 */
export function assertAvatarIsUploadersOwn(uploaderId: string, input: Pick<FileUploadRequest, "category" | "userId">): void {
	if (input.category === "USER_AVATAR" && !isOwnPersonalUpload(uploaderId, input)) {
		throw new FileUploadForbiddenError("Cannot upload avatar for another user");
	}
}
