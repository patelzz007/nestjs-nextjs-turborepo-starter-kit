import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { AnalyticsInterval } from "@workspace/shared";
import { z } from "zod";

import { TypedConfigService } from "../../../../config/typed-config.service";
import { ConcurrencyLimiter } from "../../../../platform/application/concurrency-limiter";
import { DependencyUnavailableError } from "../../../../platform/application/errors/app-error";
import { databasePoolBudget } from "../../../../prisma/prisma-client-setup";
import type { SystemDatabaseContext } from "../../../../prisma/tenant-context";
import { TenantTransactionService } from "../../../../prisma/tenant-transaction.service";
import type { AnalyticsScope, AnalyticsWindow } from "../../domain/value-objects/analytics-scope.value-object";
import { PLATFORM_ANALYTICS_READ_OPERATION } from "../../application/ports/reporting.tokens";

/**
 * Time budget of ONE analytics statement. A dashboard or export runs a handful
 * of aggregates over at most 366 days, each served by a `(scope, timestamp)`
 * index; one that still runs this long is cancelled by Postgres rather than
 * holding a pooled connection (and the request) open indefinitely.
 */
export const ANALYTICS_STATEMENT_TIMEOUT_MS = 10_000;

/** Postgres SQLSTATE `query_canceled` — raised when `statement_timeout` fires. */
const POSTGRES_QUERY_CANCELED = "57014";

/** Prisma: a raw query failed (the driver adapter's error is in `meta`). */
const PRISMA_RAW_QUERY_FAILED = "P2010";

const RawQueryFailureMetaSchema = z.object({ driverAdapterError: z.object({ cause: z.object({ code: z.string() }) }) });

/** Postgres `interval` step of one bucket, bound as a parameter and cast — never interpolated. */
const BUCKET_STEP: Readonly<Record<AnalyticsInterval, string>> = {
	day: "1 day",
	week: "1 week",
	month: "1 month",
};

/** An aggregate without GROUP BY always yields one row; none means the statement itself is wrong. */
export class AnalyticsAggregateRowMissingError extends Error {
	public constructor() {
		super("An analytics aggregate returned no row");
		this.name = "AnalyticsAggregateRowMissingError";
	}
}

/** A report statement ran past {@link ANALYTICS_STATEMENT_TIMEOUT_MS}: 503, the caller may retry with a shorter range. */
export class AnalyticsQueryTimeoutError extends DependencyUnavailableError {
	public constructor(cause: Error) {
		super({
			code: "ANALYTICS_QUERY_TIMEOUT",
			message: "The report took too long to compute. Choose a shorter date range or a coarser interval and try again.",
			cause,
		});
	}
}

/** Whether `error` is Postgres cancelling a statement for exceeding `statement_timeout`. */
export function isStatementTimeout(error: Error): boolean {
	if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== PRISMA_RAW_QUERY_FAILED) {
		return false;
	}
	const meta = RawQueryFailureMetaSchema.safeParse(error.meta);
	return meta.success && meta.data.driverAdapterError.cause.code === POSTGRES_QUERY_CANCELED;
}

/**
 * `date_trunc(interval, <epoch-ms column> as local time in the window's zone)` —
 * the LOCAL start of the bucket a timestamp falls in (a `timestamp without
 * time zone`). Weeks start on Monday (Postgres' ISO week), months on the 1st.
 */
export function localBucketOf(epochMsColumn: Prisma.Sql, window: AnalyticsWindow): Prisma.Sql {
	return Prisma.sql`date_trunc(${window.interval}, to_timestamp(${epochMsColumn} / 1000.0) AT TIME ZONE ${window.timeZone})`;
}

/**
 * CTE `buckets(local_start, start_ms, end_ms, is_partial)`: EVERY bucket of the
 * window, generated in Postgres. Buckets step through LOCAL wall-clock time, so
 * a day is 23 or 25 hours across a DST change and a month is its real length;
 * `start_ms` / `end_ms` are clipped to the window and `is_partial` marks a
 * clipped bucket. Join facts on `local_start` (see {@link localBucketOf}).
 */
export function bucketsCte(window: AnalyticsWindow): Prisma.Sql {
	const step = BUCKET_STEP[window.interval];
	const localStartMs = Prisma.sql`(EXTRACT(EPOCH FROM (g.local_start AT TIME ZONE ${window.timeZone})) * 1000)::bigint`;
	const localEndMs = Prisma.sql`(EXTRACT(EPOCH FROM ((g.local_start + ${step}::interval) AT TIME ZONE ${window.timeZone})) * 1000)::bigint`;
	return Prisma.sql`buckets AS (
		SELECT g.local_start,
		       GREATEST(${localStartMs}, ${window.fromMs}::bigint) AS start_ms,
		       LEAST(${localEndMs}, ${window.toMs}::bigint) AS end_ms,
		       (${localStartMs} < ${window.fromMs}::bigint OR ${localEndMs} > ${window.toMs}::bigint) AS is_partial
		FROM generate_series(
			${localBucketOf(Prisma.sql`${window.fromMs}::bigint`, window)},
			${localBucketOf(Prisma.sql`(${window.toMs}::bigint - 1)`, window)},
			${step}::interval
		) AS g(local_start)
	)`;
}

/** `sum / count` rounded to whole minor units, 0 when there is nothing to average — computed in SQL. */
export function averageSql(sum: Prisma.Sql, count: Prisma.Sql): Prisma.Sql {
	return Prisma.sql`CASE WHEN ${count} = 0 THEN 0 ELSE ROUND(${sum}::numeric / ${count}) END::bigint`;
}

/**
 * Runs one analytics statement inside a short transaction that first sets
 * `statement_timeout` to {@link ANALYTICS_STATEMENT_TIMEOUT_MS} (`SET LOCAL`:
 * it ends with the transaction, the pooled connection is untouched), then
 * parses the rows with `schema`. A timeout becomes {@link AnalyticsQueryTimeoutError}.
 * A tenant or customer scope reuses the session already bound to the call.
 * A platform scope runs as `reporting.platform_analytics.read`.
 */
/**
 * How many analytics transactions one process holds at once: half its request pool. A dashboard
 * fans out five to seven aggregates; unbounded, they could take every pooled connection, and any
 * other transaction (a request, a scheduled job) would then wait past Prisma's `maxWait` and fail.
 * Bounded, the extra aggregates queue in-process before they take a connection.
 */
export function analyticsConcurrencyLimit(requestPoolConnections: number): number {
	return Math.max(1, Math.floor(requestPoolConnections / 2));
}

/** A Prisma failure, the only kind a statement timeout arrives as. */
const KnownRequestErrorSchema = z.instanceof(Prisma.PrismaClientKnownRequestError);

/** The transaction one aggregate runs in: the caller's bound session, or the platform analytics system operation. */
type AnalyticsSession = <TResult>(work: (tx: Prisma.TransactionClient) => Promise<TResult>) => Promise<TResult>;

/** The one row an aggregate without GROUP BY returns. */
function onlyRow<TRow>(rows: readonly TRow[]): TRow {
	const [row] = rows;
	if (row === undefined) {
		throw new AnalyticsAggregateRowMissingError();
	}
	return row;
}

@Injectable()
export class AnalyticsSqlRunner {
	private readonly limiter: ConcurrencyLimiter;

	public constructor(
		@Inject(TenantTransactionService) private readonly transactions: Pick<TenantTransactionService, "withBoundSession" | "withSystemOperation">,
		@Inject(TypedConfigService) config: Pick<TypedConfigService, "database">,
	) {
		this.limiter = new ConcurrencyLimiter(analyticsConcurrencyLimit(databasePoolBudget(config.database.poolMax).request));
	}

	/** A repository's read in the caller's bound session, counted against the same limit as the aggregates. */
	public callerRead<TResult>(reason: string, work: (db: Prisma.TransactionClient) => Promise<TResult>): Promise<TResult> {
		return this.limiter.run(() => this.transactions.withBoundSession(reason, work));
	}

	/** A repository's read as a system operation, counted against the same limit as the aggregates. */
	public systemRead<TResult>(context: SystemDatabaseContext, work: (db: Prisma.TransactionClient) => Promise<TResult>): Promise<TResult> {
		return this.limiter.run(() => this.transactions.withSystemOperation(context, work));
	}

	public rowsFor<TRow>(scope: AnalyticsScope, schema: z.ZodType<TRow>, sql: Prisma.Sql): Promise<TRow[]> {
		return scope.kind === "platform" ? this.platformRows(schema, sql) : this.rows(schema, sql);
	}

	public rowFor<TRow>(scope: AnalyticsScope, schema: z.ZodType<TRow>, sql: Prisma.Sql): Promise<TRow> {
		return scope.kind === "platform" ? this.platformRow(schema, sql) : this.row(schema, sql);
	}

	public rows<TRow>(schema: z.ZodType<TRow>, sql: Prisma.Sql): Promise<TRow[]> {
		return this.aggregate(schema, sql, (work) => this.transactions.withBoundSession("Analytics aggregate", work));
	}

	/** {@link rows} for a statement that returns exactly one row (an aggregate without GROUP BY). */
	public async row<TRow>(schema: z.ZodType<TRow>, sql: Prisma.Sql): Promise<TRow> {
		return onlyRow(await this.rows(schema, sql));
	}

	private platformRows<TRow>(schema: z.ZodType<TRow>, sql: Prisma.Sql): Promise<TRow[]> {
		return this.aggregate(schema, sql, (work) =>
			this.transactions.withSystemOperation({ operation: PLATFORM_ANALYTICS_READ_OPERATION, reason: "Platform analytics aggregate", actorUserId: null }, work),
		);
	}

	private async platformRow<TRow>(schema: z.ZodType<TRow>, sql: Prisma.Sql): Promise<TRow> {
		return onlyRow(await this.platformRows(schema, sql));
	}

	/** One statement under `statement_timeout` in `session`, its rows parsed with `schema`; a timeout becomes {@link AnalyticsQueryTimeoutError}. */
	private async aggregate<TRow>(schema: z.ZodType<TRow>, sql: Prisma.Sql, session: AnalyticsSession): Promise<TRow[]> {
		try {
			const rows = await this.limiter.run(() =>
				session(async (tx) => {
					await tx.$queryRaw`SELECT set_config('statement_timeout', ${String(ANALYTICS_STATEMENT_TIMEOUT_MS)}, true)`;
					return tx.$queryRaw(sql);
				}),
			);
			return schema.array().parse(rows);
		} catch (error) {
			const failure = KnownRequestErrorSchema.safeParse(error);
			if (failure.success && isStatementTimeout(failure.data)) {
				throw new AnalyticsQueryTimeoutError(failure.data);
			}
			throw error;
		}
	}
}
