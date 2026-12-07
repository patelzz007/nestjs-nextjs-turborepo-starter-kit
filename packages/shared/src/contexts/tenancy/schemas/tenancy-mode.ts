import { z } from "zod";
import { idSchema } from "../../../schemas/api/id";

/** The id of the one tenant a single-mode deployment serves. Whether it is single or multi: `@kit/tenancy`'s `TenancyModeSchema`. */
export const TenantIdSchema = idSchema("Tenant");

export type TenantId = z.output<typeof TenantIdSchema>;
