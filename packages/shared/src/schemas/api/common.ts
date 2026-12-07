import { z } from "zod";

import { EpochMsSchema } from "@kit/core/contracts";

// Epoch milliseconds, the one time representation across the database, the API and the UI, is the kit's
// (`@kit/core/contracts`); this vocabulary re-exports it for every product surface.
export { epochMs, EpochMsSchema, nowEpochMs, type EpochMs } from "@kit/core/contracts";

/**
 * Base response schema for all database entity responses.
 *
 * Every entity response schema should extend this via `.extend()` so that
 * `createdAt`, `updatedAt`, `isDeleted`, and `deletedAt` are consistently
 * present across all endpoints. All timestamps are epoch milliseconds.
 * Deliberately NOT `.strict()`: it is a RESPONSE schema (ADR 022) — the API
 * strips unknown keys and clients must tolerate additive fields.
 */
export const BaseResponseSchema = z.object({
	createdAt: EpochMsSchema.meta({
		description: "Epoch milliseconds when the record was created",
		example: 1786300000000,
	}),
	updatedAt: EpochMsSchema.meta({
		description: "Epoch milliseconds when the record was last updated",
		example: 1786300000000,
	}),
	isDeleted: z.boolean().meta({
		description: "Soft-delete flag — false means the record is active",
		example: false,
	}),
	deletedAt: EpochMsSchema.nullable().meta({
		description: "Epoch milliseconds when soft-delete occurred, or null if active",
		example: null,
	}),
});

export type BaseResponse = z.output<typeof BaseResponseSchema>;

// The JSON-safe data value the response envelope carries is the kit's (`@kit/core/contracts`).
export { DataValueSchema, type DataPrimitive, type DataValue } from "@kit/core/contracts";
