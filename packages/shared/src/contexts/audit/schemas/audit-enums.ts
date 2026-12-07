/** Audit enums that mirror Prisma's generated enums (`IpAddressScope` on `AuditLog`). */

// ── IP Address Scope ──────────────────────────────────────────────────────

/** Address class of a client IP (mirrors the Prisma enum `IpAddressScope`; defined by `@kit/http`'s IP classifier). */
export { IpAddressScopeSchema, type IpAddressScope } from "@kit/http/contracts";
