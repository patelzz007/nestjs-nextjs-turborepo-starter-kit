import type { Prisma } from "@prisma/client";

import type { ActorContext } from "../../application/actor-context";
import { toRlsTransactionScope, USER_OWNED_DATA_SCOPE, type RlsTransactionScope } from "../unit-of-work/actor-to-rls-context";

/** The one `TenantTransactionService` method an exporter needs. */
export interface PersonTransactions {
	withRlsContext<TResult>(scope: RlsTransactionScope, handler: (tx: Prisma.TransactionClient) => Promise<TResult>): Promise<TResult>;
}

/**
 * Reads for a personal-data export under **the person's own RLS context** (ADR 077): the same scope their
 * own requests get, so the database itself keeps an export to rows that person may read.
 */
export function readAsPerson<TResult>(transactions: PersonTransactions, person: ActorContext, work: (tx: Prisma.TransactionClient) => Promise<TResult>): Promise<TResult> {
	return transactions.withRlsContext(toRlsTransactionScope(person, USER_OWNED_DATA_SCOPE), work);
}
