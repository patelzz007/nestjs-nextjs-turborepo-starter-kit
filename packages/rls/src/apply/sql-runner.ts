import { z } from "zod";

/**
 * Running generated security SQL: each script in one explicit transaction, with a bounded lock wait and a retry on
 * lock contention. `ALTER TABLE … ENABLE ROW LEVEL SECURITY` / `CREATE POLICY` take ACCESS EXCLUSIVE locks table by
 * table; a running application touching the same tables in another order can deadlock with it. On a deadlock or a
 * lock timeout the whole transaction rolls back, so retrying the (idempotent) script is safe.
 *
 * The database is reached through the two methods used, so `pg`'s `Pool` and `PoolClient` plug in unchanged.
 */

/** A server notice (`RAISE NOTICE`). */
export interface SqlNotice {
	readonly message?: string | undefined;
}

/** One checked-out connection: statements, notices, and its return to the pool. */
export interface SqlSessionClient {
	query(text: string, values?: string[]): PromiseLike<object>;
	on(event: "notice", listener: (notice: SqlNotice) => void): object;
	off(event: "notice", listener: (notice: SqlNotice) => void): object;
	release(): void;
}

/** Where connections come from. */
export interface SqlSessionPool {
	connect(): PromiseLike<SqlSessionClient>;
}

/** Where progress is reported, one line at a time. */
export type SqlRunLog = (line: string) => void;

/** One SQL script to run: a name for the progress log, and its text. */
export interface SqlScript {
	readonly path: string;
	readonly sql: string;
}

/** How the generated policy cleanup names each undeclared policy it drops (its `RAISE NOTICE`). */
export const UNDECLARED_POLICY_NOTICE = "Dropping undeclared policy";

/** The flag that lets a production apply drop policies the declarations no longer name. */
export const ALLOW_POLICY_DROPS_FLAG = "--allow-policy-drops";

/**
 * Whether this apply may drop undeclared policies: always outside production (a renamed policy is routine there), in
 * production only when the operator passes {@link ALLOW_POLICY_DROPS_FLAG}.
 *
 * **How to use:** `policyDropsAllowed(process.argv, process.env.NODE_ENV)`.
 * **Where to use:** the apply script, to choose the cleanup's drop switch.
 * **Design:** pure policy function (inputs injected, no ambient reads).
 */
export function policyDropsAllowed(args: readonly string[], nodeEnv: string | undefined): boolean {
	return nodeEnv !== "production" || args.includes(ALLOW_POLICY_DROPS_FLAG);
}

/**
 * A connection URL without Prisma's query parameters (`?schema=…`), which `pg` does not understand.
 *
 * **How to use:** `new Pool({ connectionString: stripPrismaQueryParams(url) })`.
 * **Where to use:** scripts that reuse Prisma's `DATABASE_URL` with `pg`.
 * **Design:** pure string helper.
 */
export function stripPrismaQueryParams(databaseUrl: string): string {
	const questionMark = databaseUrl.indexOf("?");
	return questionMark === -1 ? databaseUrl : databaseUrl.slice(0, questionMark);
}

/** Deadlock (`40P01`) and lock-timeout (`55P03`) are transient when another session holds table locks. */
const RETRYABLE_SQLSTATES: ReadonlySet<string> = new Set(["40P01", "55P03"]);
/** How many times one script is attempted before the error is raised. */
export const SQL_SCRIPT_MAX_ATTEMPTS = 6;
/** How long one statement waits for a lock before the attempt is abandoned and retried. */
const LOCK_TIMEOUT = "10s";
/** The first retry's wait; each further retry doubles it. */
const FIRST_BACKOFF_MS = 500;

/** A database error's SQLSTATE and message (anything else thrown is never retried). */
const PgErrorSchema = z.object({ code: z.string(), message: z.string() });

/**
 * Resolves after `ms` milliseconds (the default retry wait).
 *
 * **Design:** private timer adapter (replaceable through `options.sleep`).
 */
async function delay(ms: number): Promise<void> {
	await new Promise<void>((resolveDelay: () => void): void => {
		setTimeout(resolveDelay, ms);
	});
}

/** The transaction-local setting a script reads (the policy cleanup's drop switch), and its value. */
export interface SqlTransactionOptions {
	readonly setting: string;
	readonly value: string;
	/** Waits between attempts (the real clock unless a test passes its own). */
	readonly sleep?: ((ms: number) => Promise<void>) | undefined;
}

/**
 * Runs one script atomically on a dedicated connection, retrying on deadlock or lock timeout. The undeclared policies
 * the generated cleanup drops are reported to `log`; PostgreSQL's own "does not exist, skipping" notices are not.
 *
 * **How to use:** `await runSqlInTransaction(pool, sql, console.log, { setting: "app.allow_policy_drops", value: "on" })`.
 * **Where to use:** applying one generated security script.
 * **Design:** Retry with exponential backoff, only for transient SQLSTATEs; the pool is a two-method port (Dependency Inversion).
 */
export async function runSqlInTransaction(pool: SqlSessionPool, sql: string, log: SqlRunLog, options: SqlTransactionOptions): Promise<void> {
	const sleep = options.sleep ?? delay;
	for (let attempt = 1; ; attempt += 1) {
		const client = await pool.connect();
		const reportNotice = (notice: SqlNotice): void => {
			if (notice.message?.startsWith(UNDECLARED_POLICY_NOTICE) === true) {
				log(`    ${notice.message}`);
			}
		};
		client.on("notice", reportNotice);
		try {
			await client.query("BEGIN");
			await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
			await client.query("SELECT set_config($1, $2, true)", [options.setting, options.value]);
			await client.query(sql);
			await client.query("COMMIT");
			return;
		} catch (error) {
			await client.query("ROLLBACK");
			const parsed = PgErrorSchema.safeParse(error);
			if (!parsed.success || !RETRYABLE_SQLSTATES.has(parsed.data.code) || attempt >= SQL_SCRIPT_MAX_ATTEMPTS) {
				throw error;
			}
			const backoffMs = FIRST_BACKOFF_MS * 2 ** (attempt - 1);
			log(
				`    ${parsed.data.message} — retrying in ${String(backoffMs)}ms (attempt ${String(attempt + 1)}/${String(SQL_SCRIPT_MAX_ATTEMPTS)}). Stop the running API to avoid lock contention.`,
			);
			await sleep(backoffMs);
		} finally {
			client.off("notice", reportNotice);
			client.release();
		}
	}
}

/**
 * Runs scripts in order, each in its own transaction (the same retry on lock contention).
 *
 * **How to use:** `await runSqlScripts(pool, scripts, console.log, options)`.
 * **Where to use:** the product's `db:apply-security` script, after {@link buildRlsApplyPlan}.
 * **Design:** sequential composition of {@link runSqlInTransaction} (order matters: roles before grants).
 */
export async function runSqlScripts(pool: SqlSessionPool, scripts: readonly SqlScript[], log: SqlRunLog, options: SqlTransactionOptions): Promise<void> {
	for (const script of scripts) {
		log(`  → ${script.path}`);
		await runSqlInTransaction(pool, script.sql, log, options);
	}
}
