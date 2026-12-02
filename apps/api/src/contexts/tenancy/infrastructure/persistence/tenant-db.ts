import type { Prisma } from "@prisma/client";

/** The unit-of-work transaction every tenants repository is bound to. */
export type TenantsDb = Prisma.TransactionClient;
