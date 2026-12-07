import type { AccountErasureStore as KitAccountErasureStore } from "@kit/privacy";

import type { SystemOperationName } from "../../../../platform/application/system-operation-names";

// The store port is @kit/privacy's; here it is bound to this product's system-operation catalogue (ADR 077).
export type { AccountErasureRecord, NewAccountErasure } from "@kit/privacy";

/**
 * The erasure requests (`AccountErasure`). Reads of one's own request run under the person's RLS context;
 * every write runs under a privacy system operation.
 */
export type AccountErasureStore = KitAccountErasureStore<SystemOperationName>;

export const ACCOUNT_ERASURE_STORE = Symbol("ACCOUNT_ERASURE_STORE");
export const ACCOUNT_ERASURE_SERVICE = Symbol("ACCOUNT_ERASURE_SERVICE");
