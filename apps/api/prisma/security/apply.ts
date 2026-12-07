import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	buildRlsApplyPlan,
	buildRowAuditSql,
	planRowAudit,
	policyDropsAllowed,
	PRISMA_MIGRATIONS_TABLE,
	ROW_AUDIT_TRIGGER,
	runSqlInTransaction,
	runSqlScripts as runKitSqlScripts,
	stripPrismaQueryParams,
	type RlsApplyLayout,
	type RowAuditPlan,
	type SqlScript,
	type SqlTransactionOptions,
	type WithheldPrivilegeEntry,
} from "@kit/rls";
import { NodeEnvSchema, PostgresUrlEnvSchema } from "@workspace/shared";
import { Pool } from "pg";
import { z } from "zod";

import {
	buildDataChangeCaptureSql,
	DATA_CHANGE_ROW_TRIGGER,
	DATA_CHANGE_TRUNCATE_TRIGGER,
	planDataChangeCapture,
	type DataChangeCatalogTable,
	type DataChangeCapturePlan,
} from "./data-change-capture.js";
import { APP_RUNTIME_ROLE, buildWithheldPrivilegeRevocationSql, listWithheldPrivileges } from "./withheld-privileges.js";
import { ALLOW_POLICY_DROPS_SETTING, GENERATED_SQL_PATHS } from "./generator/index.js";

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The generated SQL folder and its apply order (the generator's five files). */
export const RLS_APPLY_LAYOUT: RlsApplyLayout = { folder: "prisma/rls", order: GENERATED_SQL_PATHS };

/** The roles whose statements stamp the row audit columns (they EXECUTE `app_current_actor()`). */
export const ROW_AUDIT_EXECUTE_ROLES: readonly string[] = ["app_runtime", "app_enumerator", "analytics_consumer"];

/** Where the apply reports its progress, one line at a time. */
export type RlsApplyLog = (line: string) => void;

function writeLine(line: string): void {
	process.stdout.write(`${line}\n`);
}
/**
 * What the database tools read from the environment: the database they act on, and whether it is production.
 * Nothing else — they also run where the API's other settings (secrets, app URLs) do not exist, such as a CI job
 * that only has a database, so they never validate the API's full configuration.
 */
export const DatabaseToolEnvSchema = z.object({
	DATABASE_URL: PostgresUrlEnvSchema,
	NODE_ENV: NodeEnvSchema.optional(),
});

export type DatabaseToolEnv = z.output<typeof DatabaseToolEnvSchema>;

/** The database tools' environment is invalid. Names the variables and the rule they break, never their values. */
export class DatabaseToolEnvError extends Error {
	public constructor(problems: readonly string[]) {
		super(`Invalid database tool environment:\n${problems.map((problem): string => `  - ${problem}`).join("\n")}`);
		this.name = "DatabaseToolEnvError";
	}
}

/** Reads the database tools' environment. The caller loads it first (`dotenv run`, or seed-bootstrap.ts). */
export function readDatabaseToolEnv(env: NodeJS.ProcessEnv = process.env): DatabaseToolEnv {
	const parsed = DatabaseToolEnvSchema.safeParse(env);
	if (!parsed.success) {
		throw new DatabaseToolEnvError(parsed.error.issues.map((issue): string => `${issue.path.join(".")}: ${issue.message}`));
	}
	return parsed.data;
}

/** The validated `DATABASE_URL` the database tools act on. */
export function getDatabaseUrl(): string {
	return readDatabaseToolEnv().DATABASE_URL;
}

/** The transaction-local drop switch the generated policy cleanup reads. */
function policyDrops(allowPolicyDrops: boolean): SqlTransactionOptions {
	return { setting: ALLOW_POLICY_DROPS_SETTING, value: allowPolicyDrops ? "on" : "off" };
}

/**
 * Runs SQL scripts in order, each in its own transaction (the same retry on lock contention as the
 * security apply). `pnpm db:security-snapshot --upgrade-from` uses it to build a database the way an
 * older release left it before the current security SQL is applied on top.
 */
export async function runSqlScripts(databaseUrl: string, scripts: readonly SqlScript[], log: RlsApplyLog = writeLine): Promise<void> {
	const pool = new Pool({ connectionString: stripPrismaQueryParams(databaseUrl) });
	try {
		await runKitSqlScripts(pool, scripts, log, policyDrops(false));
	} finally {
		await pool.end();
	}
}

/** The grants file the plan runs last; the withheld-privilege REVOKEs must follow its blanket grant. */
const APP_RUNTIME_GRANTS_FILE = "05-grants.sql";

/**
 * The SQL of one plan file. The final file (the `app_runtime` grants) gets the
 * generated withheld-privilege REVOKEs appended, so they commit in the SAME
 * transaction as the blanket grant — there is never a committed state in which
 * an append-only table is writable again.
 */
function sqlForPlanFile(sqlFile: string, isLast: boolean, withheld: readonly WithheldPrivilegeEntry[]): string {
	const sql = readFileSync(sqlFile, "utf8");
	if (!isLast) {
		return sql;
	}
	if (!sqlFile.endsWith(APP_RUNTIME_GRANTS_FILE)) {
		throw new Error(`The RLS plan must end with ${APP_RUNTIME_GRANTS_FILE} (withheld privileges are revoked after its blanket grant); it ends with ${sqlFile}`);
	}
	return `${sql}\n${buildWithheldPrivilegeRevocationSql(withheld)}\n`;
}

const PrivilegeRowSchema = z.object({ table: z.string(), privilege: z.string(), granted: z.boolean() });

/** Fails when the live catalog still grants `app_runtime` a privilege the manifest withholds. */
async function assertPrivilegesWithheld(pool: Pool, withheld: readonly WithheldPrivilegeEntry[]): Promise<void> {
	const violations: string[] = [];
	for (const entry of withheld) {
		for (const privilege of entry.privileges) {
			const result = await pool.query("SELECT $1::text AS table, $2::text AS privilege, has_table_privilege($3, $4, $2) AS granted", [
				entry.table,
				privilege,
				APP_RUNTIME_ROLE,
				`public."${entry.table}"`,
			]);
			const row = PrivilegeRowSchema.parse(result.rows.at(0));
			if (row.granted) {
				violations.push(`${row.table}: ${row.privilege}`);
			}
		}
	}
	if (violations.length > 0) {
		throw new Error(`${APP_RUNTIME_ROLE} still holds withheld privileges: ${violations.join(", ")}`);
	}
}

const CatalogTableRowSchema = z.object({
	name: z.string(),
	primary_key_columns: z.array(z.string()),
	columns: z.array(z.string()),
});

/** Every ordinary / partitioned table in `public` (Prisma's bookkeeping table aside) with its primary key and columns. */
async function readDataChangeCatalog(pool: Pool): Promise<DataChangeCatalogTable[]> {
	const result = await pool.query(
		`SELECT c.relname AS name,
		        COALESCE((SELECT array_agg(a.attname::text ORDER BY k.position)
		                    FROM pg_index i
		                    CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, position)
		                    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
		                   WHERE i.indrelid = c.oid AND i.indisprimary), ARRAY[]::text[]) AS primary_key_columns,
		        (SELECT array_agg(a.attname::text ORDER BY a.attnum)
		           FROM pg_attribute a
		          WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns
		   FROM pg_class c
		   JOIN pg_namespace n ON n.oid = c.relnamespace
		  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname <> $1
		  ORDER BY c.relname`,
		[PRISMA_MIGRATIONS_TABLE],
	);
	return z
		.array(CatalogTableRowSchema)
		.parse(result.rows)
		.map((row): DataChangeCatalogTable => ({ name: row.name, primaryKeyColumns: row.primary_key_columns, columns: row.columns }));
}

const TriggerRowSchema = z.object({ table: z.string(), trigger: z.string() });

/** Fails unless every captured table carries both capture triggers and no exempt table carries either. */
async function assertDataChangeCaptureInstalled(pool: Pool, plan: DataChangeCapturePlan): Promise<void> {
	const result = await pool.query(
		`SELECT c.relname AS table, t.tgname AS trigger
		   FROM pg_trigger t
		   JOIN pg_class c ON c.oid = t.tgrelid
		   JOIN pg_namespace n ON n.oid = c.relnamespace
		  WHERE n.nspname = 'public' AND NOT t.tgisinternal AND t.tgenabled <> 'D' AND t.tgname IN ($1, $2)`,
		[DATA_CHANGE_ROW_TRIGGER, DATA_CHANGE_TRUNCATE_TRIGGER],
	);
	const installed = new Set(
		z
			.array(TriggerRowSchema)
			.parse(result.rows)
			.map((row): string => `${row.table}.${row.trigger}`),
	);
	const triggers: readonly string[] = [DATA_CHANGE_ROW_TRIGGER, DATA_CHANGE_TRUNCATE_TRIGGER];
	const missing = plan.captured.flatMap((table): string[] =>
		triggers.map((trigger: string): string => `${table.name}.${trigger}`).filter((key: string): boolean => !installed.has(key)),
	);
	const unexpected = plan.exempt.flatMap((table: string): string[] =>
		triggers.map((trigger: string): string => `${table}.${trigger}`).filter((key: string): boolean => installed.has(key)),
	);
	if (missing.length > 0 || unexpected.length > 0) {
		throw new Error(
			`Data-change capture is not installed as planned. Missing (or disabled): ${missing.join(", ") || "none"}. On exempt tables: ${unexpected.join(", ") || "none"}.`,
		);
	}
}

/** Fails unless every audited table carries the `row_audit` trigger. */
async function assertRowAuditInstalled(pool: Pool, plan: RowAuditPlan): Promise<void> {
	const result = await pool.query(
		`SELECT c.relname AS table, t.tgname AS trigger
		   FROM pg_trigger t
		   JOIN pg_class c ON c.oid = t.tgrelid
		   JOIN pg_namespace n ON n.oid = c.relnamespace
		  WHERE n.nspname = 'public' AND NOT t.tgisinternal AND t.tgenabled <> 'D' AND t.tgname = $1`,
		[ROW_AUDIT_TRIGGER],
	);
	const installed = new Set(
		z
			.array(TriggerRowSchema)
			.parse(result.rows)
			.map((row): string => row.table),
	);
	const missing = plan.audited.filter((table: string): boolean => !installed.has(table));
	if (missing.length > 0) {
		throw new Error(`The row audit trigger is not installed on: ${missing.join(", ")}.`);
	}
}

export interface ApplySecurityOptions {
	/** Drop policies on listed tables that table-policies.ts no longer declares (otherwise the apply fails on one). */
	readonly allowPolicyDrops: boolean;
}

/**
 * Apply the generated security SQL (`prisma/rls/*.sql`) via the Node `pg` driver.
 *
 * The file list comes from `@kit/rls`'s `buildRlsApplyPlan` ({@link RLS_APPLY_LAYOUT}), which validates disk
 * drift and helper use-before-definition BEFORE any SQL runs — so ordering bugs fail here instead of against a
 * fresh database. The privileges withheld from `app_runtime` (`prisma/security/withheld-privileges.ts`) are
 * revoked with the final grants file and then verified against the live catalog. Then the row-level data-change
 * capture triggers (`prisma/security/data-change-capture.ts`) and the base-model row audit (`@kit/rls`'s
 * `buildRowAuditSql`) are planned against the live catalog, installed, and verified.
 *
 * No local `psql` binary required — only a reachable `DATABASE_URL` (Docker Postgres on localhost is fine).
 * Progress lines go to `log` (stdout by default). Run it with `pnpm db:apply-security`.
 */
export async function applyRowLevelSecurity(
	log: RlsApplyLog = writeLine,
	targetDatabaseUrl: string = getDatabaseUrl(),
	options: ApplySecurityOptions = { allowPolicyDrops: policyDropsAllowed([], readDatabaseToolEnv().NODE_ENV) },
): Promise<void> {
	const databaseUrl = stripPrismaQueryParams(targetDatabaseUrl);
	const sqlFiles = buildRlsApplyPlan(apiDir, RLS_APPLY_LAYOUT);
	const withheld: WithheldPrivilegeEntry[] = listWithheldPrivileges();
	const pool = new Pool({ connectionString: databaseUrl });

	log("Applying Row-Level Security (idempotent) ...");

	try {
		for (const [index, sqlFile] of sqlFiles.entries()) {
			const relative = sqlFile.startsWith(apiDir) ? sqlFile.slice(apiDir.length + 1) : sqlFile;
			log(`  → ${relative}`);
			await runSqlInTransaction(pool, sqlForPlanFile(sqlFile, index === sqlFiles.length - 1, withheld), log, policyDrops(options.allowPolicyDrops));
		}

		await assertPrivilegesWithheld(pool, withheld);
		log(`  ✓ ${String(withheld.length)} tables keep their withheld ${APP_RUNTIME_ROLE} privileges`);

		// Row-level data-change capture (prisma/security/data-change-capture.ts): planned against the live catalog, so a table
		// created by a migration since the last apply is captured now — or the apply fails on its unclassified columns.
		const capturePlan: DataChangeCapturePlan = planDataChangeCapture(await readDataChangeCatalog(pool));
		log("  → data-change capture triggers");
		await runSqlInTransaction(pool, buildDataChangeCaptureSql(capturePlan), log, policyDrops(false));
		await assertDataChangeCaptureInstalled(pool, capturePlan);
		log(`  ✓ ${String(capturePlan.captured.length)} tables capture every row change (${String(capturePlan.exempt.length)} declared exempt)`);

		// Base-model audit columns (@kit/rls's row audit): every table must carry them; the trigger fills them.
		const auditPlan: RowAuditPlan = planRowAudit(await readDataChangeCatalog(pool));
		if (auditPlan.missing.length > 0) {
			const gaps = auditPlan.missing.map((gap): string => `${gap.table} (${gap.columns.join(", ")})`).join("; ");
			throw new Error(`Tables without the base model's audit columns: ${gaps}. Every model must extend BaseModel (prisma/models) — run \`pnpm db:schema\`, then migrate.`);
		}
		log("  → row audit triggers");
		await runSqlInTransaction(pool, buildRowAuditSql(auditPlan, ROW_AUDIT_EXECUTE_ROLES), log, policyDrops(false));
		await assertRowAuditInstalled(pool, auditPlan);
		log(`  ✓ ${String(auditPlan.audited.length)} tables stamp who and when on every write`);
		log("RLS applied successfully.");
	} finally {
		await pool.end();
	}
}
