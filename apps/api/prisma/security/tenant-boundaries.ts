import type { TenantBoundary, TenantBoundaryMode } from "@kit/rls";

import type { ColumnOf, TableName } from "./table-types";

/**
 * The tenant boundary of every tenant table (ADR 098): a RESTRICTIVE policy generated beside the table's permissive
 * ones. PostgreSQL ORs permissive policies and ANDs restrictive ones, so no permissive rule — today's or one written
 * tomorrow that forgets its tenant check — can return or write another tenant's row while a tenant is bound.
 *
 * Every table with a `tenantId` column must be listed (a missing one does not compile). An entry is one of:
 *
 * - `"derived"`: the mode its rules imply (generator/tenant-boundary.ts): a table only members and system
 *   operations reach requires a bound tenant (`bindingRequired`); a table with a public, owner, customer or API-key
 *   path keeps `bound`. Use this unless there is a written reason not to.
 * - `{ mode, reason }`: an override, with why the derived mode is wrong for this table.
 * - `{ exempt }`: no boundary at all, with why. Reviewed like a withheld privilege.
 *
 * The modes, as SQL (bypass = this table's system-operation bypass, current = the bound tenant):
 *
 * | Mode | A row passes when |
 * |---|---|
 * | `bound` | bypass, or no tenant is bound, or its tenant is the bound one |
 * | `boundOrPlatform` | as `bound`, or the row has no tenant (a platform-wide row) |
 * | `bindingRequired` | bypass, or a tenant is bound and it is the row's |
 * | `bindingRequiredOrPlatform` | as `bindingRequired`, or the row has no tenant |
 */

/** Every table paired with each of its columns, one pair per column. */
type TableColumnPair = {
	readonly [Table in TableName]: { readonly [Column in ColumnOf<Table>]: { readonly table: Table; readonly column: Column } }[ColumnOf<Table>];
}[TableName];

/** A table with a `tenantId` column. */
export type TenantTable = Extract<TableColumnPair, { readonly column: "tenantId" }>["table"];

/** A table whose tenant is held in a column with another name (the `Tenant` table itself: its `id`). */
export interface ColumnTenantBoundary<Table extends TableName> {
	readonly column: ColumnOf<Table>;
	readonly mode: TenantBoundaryMode;
	readonly reason: string;
}

export const TENANT_BOUNDARIES: Readonly<Record<TenantTable, TenantBoundary>> = {
	AuditLegalHold: "derived",
	AuditLog: "derived",
	AuthorizationAudit: "derived",
	Broadcast: "derived",
	BroadcastReport: "derived",
	DataChangeLog: "derived",
	FeatureFlagOverride: "derived",
	InAppNotification: "derived",
	Location: "derived",
	MarketingConsent: "derived",
	Membership: "derived",
	MembershipLocationScope: "derived",
	Notification: "derived",
	NotificationDelivery: "derived",
	PaymentEvent: "derived",
	PaymentIntent: "derived",
	ResourceAcl: "derived",
	Reward: "derived",
	RewardAudienceMember: "derived",
	RewardAuditLog: "derived",
	RewardImage: "derived",
	RewardLocationScope: "derived",
	RewardRedemption: "derived",
	RewardSale: "derived",
	Role: "derived",
	StoredFile: "derived",
	SupportAccessGrant: "derived",
	TenantAccessRequest: "derived",
	TenantApiKey: "derived",
	TenantAsset: "derived",
	TenantAuditLog: "derived",
	TenantBroadcastStrike: "derived",
	TenantCustomer: "derived",
	TenantCustomerBan: "derived",
	TenantEncryptionKey: "derived",
	TenantInvitation: "derived",
	TenantInvitationLocationScope: "derived",
	TenantKybFile: "derived",
	TenantLifecycleEvent: "derived",
	TenantMerchantProfile: "derived",
	TenantPlacement: "derived",
	TenantRateLimitOverride: "derived",
	TenantSlugHistory: "derived",
	TenantSuspensionAppeal: "derived",
	TenantTerminal: "derived",
	UserPermission: "derived",
	WebhookDelivery: "derived",
	WebhookEndpoint: "derived",
	WebhookEvent: "derived",
};

/** Tables whose tenant column has another name. */
export const COLUMN_TENANT_BOUNDARIES: Readonly<Record<"Tenant", ColumnTenantBoundary<"Tenant">>> = {
	Tenant: {
		column: "id",
		mode: "bound",
		reason: "A tenant route sees only its own tenant's record; with no tenant bound, the marketplace and the tenant switcher read the tenants their policies allow",
	},
};
