import type { SystemOperationName } from "../../../platform/application/system-operation-names";

/**
 * Read the bypass-only product and sample-category tables (they have no tenant column, so RLS allows them only to
 * this allowlisted system operation). Registered in the system-operation registry; the catalog routes declare it
 * with `@PlatformOperation` and the services run their transaction as it.
 */
export const CATALOG_READ_OPERATION: SystemOperationName = "catalog.product_catalog.read";

/** Write the bypass-only product and sample-category tables (see {@link CATALOG_READ_OPERATION}). */
export const CATALOG_WRITE_OPERATION: SystemOperationName = "catalog.product_catalog.write";
