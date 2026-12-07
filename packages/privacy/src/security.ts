// What this package's table needs from the product's row-level security declarations (packages plan R5). The product
// spreads these into its own declarations, whose types check every name against its schema and rule vocabulary, so
// adding the package cannot forget its security.

/** The system operations account erasure runs as: asking (and support's reads), and carrying it out. */
export interface PrivacyOperationNames {
	readonly request: "privacy.account.erasure.request";
	readonly erase: "privacy.account.erase";
}

export const PRIVACY_OPERATIONS: PrivacyOperationNames = { request: "privacy.account.erasure.request", erase: "privacy.account.erase" };

/** The database role that masks an erased person in kept records; it reads the erasure requests. */
export const ERASURE_DATABASE_ROLE = "app_erasure";

/** Every write is a privacy system operation. */
interface SystemWritePolicy {
	readonly name: "account_erasure_system_write";
	readonly rule: "system";
}

/** The person reads their own requests. */
interface OwnerReadPolicy {
	readonly name: "account_erasure_owner_read";
	readonly rule: "ownerOrSystemRead";
	readonly column: "userId";
}

/** The erasure role reads them while it masks. */
interface ErasureRoleReadPolicy {
	readonly name: "account_erasure_erasure_read";
	readonly rule: "roleRead";
	readonly to: "app_erasure";
}

export type AccountErasurePolicy = SystemWritePolicy | OwnerReadPolicy | ErasureRoleReadPolicy;

/** The `AccountErasure` table's policies: the product lists them under that table. */
export const ACCOUNT_ERASURE_POLICIES: readonly AccountErasurePolicy[] = [
	{ name: "account_erasure_system_write", rule: "system" },
	{ name: "account_erasure_owner_read", rule: "ownerOrSystemRead", column: "userId" },
	{ name: "account_erasure_erasure_read", rule: "roleRead", to: "app_erasure" },
];

/** A request ends as CANCELLED or COMPLETED, never deleted: it is the evidence the erasure was asked for and carried out. */
export const ACCOUNT_ERASURE_WITHHELD_PRIVILEGES: readonly "DELETE"[] = ["DELETE"];
