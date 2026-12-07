import { NO_TABLES, runtime, tables, type SystemOperationGroup } from "./definition";

/** The files context's RLS-bypassing operations: deletes, authorization, scan verdicts, local storage and its queue jobs (A-11). */
export const FILES_SYSTEM_OPERATIONS = {
	"queue.storage.cleanup": runtime(
		"BullMQ worker: expire abandoned uploads",
		tables("StoredFile", "FileVariant", "TenantAsset", "TenantKybFile", "UserAvatar", "ProductImage", "RewardImage", "Reward"),
	),
	"queue.storage.delete": runtime("BullMQ worker: delete a stored object from object storage and purge its CDN copies (no database access)", NO_TABLES),
	"files.delete": runtime(
		"Soft-delete a stored file and the binding rows that reference it, after the caller's permission check (product images and kanban task attachments are bypass-only); a released kanban attachment is recorded in its item's history under the deleting user",
		tables("StoredFile", "FileVariant", "ProductImage", "KanbanTaskAttachment", "KanbanTaskActivity", "User", "Broadcast"),
	),
	"files.authorization": runtime("Resolve the caller's tenant membership role to authorize a file operation", tables("Membership", "Tenant", "StoredFile")),
	"files.scan_verdict.apply": runtime(
		"Apply a malware-scan verdict to an uploaded file (state transition, resource binding) together with every category listener's reaction (e.g. KYB review status) in one transaction",
		tables("StoredFile", "FileVariant", "TenantAsset", "UserAvatar", "Product", "ProductImage", "Tenant", "TenantMerchantProfile", "TenantKybFile"),
	),
	"files.server_ingest": runtime(
		"Record and claim for scanning a file whose bytes the server itself produced (a load-test reward picture), for a context that already authorized it, and find an earlier ingest of the same bytes so it is reused",
		tables("StoredFile"),
	),
	"files.local_object.read": runtime("Read a stored file for a signed local-storage download or upload ticket", tables("StoredFile")),
	"files.local_variant.read": runtime("Read a public file's rendition for local storage", tables("StoredFile", "FileVariant")),
} satisfies SystemOperationGroup;
