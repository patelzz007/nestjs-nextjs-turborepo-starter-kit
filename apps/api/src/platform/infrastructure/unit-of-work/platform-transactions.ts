// ============================================
// platform/infrastructure/unit-of-work/platform-transactions.ts — the one transaction helper
// ============================================
// A context's service opens its RLS-scoped transaction here and works on Prisma's transaction client directly.
// Everything the per-context unit of work did is kept, because this IS that unit of work (`PrismaUnitOfWork`):
//   - the RLS session (`SET LOCAL` role, tenant, user, system operation) for the actor or the allowlisted operation;
//   - the in-transaction event collector, drained before commit (in-transaction handlers, then outbox rows);
//   - the after-commit publish of every committed event.
// What it removes is the per-context wiring that only renamed the client: a scope interface, a scope factory, a
// `*_UNIT_OF_WORK` Symbol token and its `useFactory` provider (architecture simplification, findings F1/F2).

import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

import type { ScopeFactory, TransactionalEventCollector } from "@kit/core";
import { TenantTransactionService } from "../../../prisma/tenant-transaction.service";
import { AFTER_COMMIT_PUBLISHER, type AfterCommitPublisher } from "./after-commit-publisher";
import { PrismaUnitOfWork } from "./prisma-unit-of-work";
import { TransactionalEventDispatcher } from "./transactional-event-dispatcher";

/**
 * What a service's work receives inside the transaction.
 *
 * - `db`: Prisma's interactive-transaction client, already under the RLS session.
 * - `events`: record domain events here; they are handled in this transaction and published after it commits.
 */
export interface TransactionScope {
	readonly db: Prisma.TransactionClient;
	readonly events: TransactionalEventCollector;
}

/**
 * Hands the work the transaction client and the event collector as they are.
 *
 * Principle: the simplest {@link ScopeFactory} — no repositories are built, so nothing can be cached by mistake.
 */
export class TransactionScopeFactory implements ScopeFactory<TransactionScope, Prisma.TransactionClient> {
	/**
	 * @param db - The transaction client the unit of work opened.
	 * @param events - The transaction's event collector.
	 * @returns The scope the service's work runs with.
	 */
	public create(db: Prisma.TransactionClient, events: TransactionalEventCollector): TransactionScope {
		return { db, events };
	}
}

/**
 * The application's one transaction helper: `run(actor, work)` under the actor's RLS context, or
 * `runSystemOperation(operation, actor, work)` as an allowlisted system operation.
 *
 * What: a `PrismaUnitOfWork` whose scope is `{ db, events }`, provided once by `UnitOfWorkModule`.
 * Why: every context used to declare its own scope, scope factory, token and factory provider to open the same
 * transaction; a new CRUD feature had to copy all four. Now a service injects this class and calls Prisma.
 * How to use: `this.transactions.runSystemOperation(CATALOG_WRITE_OPERATION, actor, async ({ db }) => db.product.create(...))`.
 * Where to use: application services. Keep the transaction short: no HTTP calls, emails or broker publishes inside it
 * (record an event instead; it is published after commit).
 * Principles: inheritance for reuse of a proven engine (Liskov: it is a `UnitOfWork` like any other); dependency
 * inversion (services depend on the `UnitOfWork` contract it implements); single responsibility (transactions only).
 */
@Injectable()
export class PlatformTransactions extends PrismaUnitOfWork<TransactionScope, Prisma.TransactionClient> {
	/**
	 * @param transactions - Opens the RLS-scoped transaction.
	 * @param dispatcher - Drains in-transaction handlers and outbox mappers before commit.
	 * @param publisher - Publishes committed events after commit.
	 */
	public constructor(
		transactions: TenantTransactionService,
		dispatcher: TransactionalEventDispatcher<Prisma.TransactionClient>,
		@Inject(AFTER_COMMIT_PUBLISHER) publisher: AfterCommitPublisher,
	) {
		super(transactions, new TransactionScopeFactory(), dispatcher, publisher);
	}
}
