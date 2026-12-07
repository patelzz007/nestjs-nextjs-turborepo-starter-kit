import type { UnitOfWork as KitUnitOfWork } from "@kit/core";

import type { SystemOperationName } from "./system-operation-names";

/** The kit's unit of work bound to this product's system-operation catalogue. */
export type UnitOfWork<TScope> = KitUnitOfWork<TScope, SystemOperationName>;
