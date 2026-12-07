// Browser-safe tenancy contracts: zod only, no Node or NestJS code.
import { z } from "zod";

/**
 * Whether a deployment serves one tenant or many. A product maps its own switch onto it (for example
 * `TENANCY_ENABLED=false` is single, `true` is multi).
 */
export const TenancyModeSchema = z.enum(["single", "multi"]);

export type TenancyMode = z.output<typeof TenancyModeSchema>;
