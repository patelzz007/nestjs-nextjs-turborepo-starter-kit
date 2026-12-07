import { z } from "zod";

/** Identity enums that mirror Prisma's generated enums (`DeviceType` on `RefreshToken`) plus the auth audience. */

// ── Device Type ───────────────────────────────────────────────────────────

/** Device class of a User-Agent (mirrors the Prisma enum `DeviceType`; defined by `@kit/http`'s User-Agent parser). */
export { DeviceTypeSchema, type DeviceType } from "@kit/http/contracts";

// ── Audience Type (for admin/client auth audience feature) ────────────────

export const AudienceTypeSchema = z.enum(["web", "admin", "both"]);
export type AudienceType = z.output<typeof AudienceTypeSchema>;
