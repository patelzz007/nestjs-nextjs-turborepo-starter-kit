// ============================================
// scripts/db.ts — the database tooling, one command each (run through the `db:*` package scripts)
// ============================================
//   schema [--check]                    pnpm db:schema — write (or verify) package fragments and the base model's managed blocks
//   generate-security                   pnpm db:generate-security — write prisma/rls/*.sql from prisma/security
//   check-security                      pnpm db:check-security — fail when the committed prisma/rls/*.sql is stale
//   apply-security                      pnpm db:apply-security — apply the committed security SQL, capture + audit triggers
//   check-rls-manifest                  pnpm tools db:check-rls-manifest — schema ⇄ manifest ⇄ RLS SQL drift
//   security-snapshot                   pnpm db:security-snapshot — what a fresh database enforces, as JSON
//   check-drift                         pnpm db:check-drift — prisma/migrations reproduce schema.prisma
//   check-seed-coverage                 pnpm db:check-seed-coverage — every table and column seeded
//   provision-backup-login              pnpm db:provision-backup-login — the backup's own login (BACKUP_DATABASE_URL)

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Prisma as PrismaNamespace } from "@prisma/client";
import { Pool } from "pg";

import { applyBaseModel, applyFragments } from "../prisma/engine/schema-engine";
import {
	buildRlsApplyPlan,
	collectRlsEnabledTableNames,
	findStaleGeneratedFiles,
	findUnknownWithheldPrivilegeTables,
	parsePrismaSchemaModels,
	policyDropsAllowed,
	schemaSecurityTables,
	stripSqlComments,
	type GeneratedFile,
	type SqlScript,
	type WithheldPrivilege,
} from "@kit/rls";

import { applyRowLevelSecurity, getDatabaseUrl, readDatabaseToolEnv, RLS_APPLY_LAYOUT, runSqlScripts } from "../prisma/security/apply";
import { renderSecurityArtifacts } from "../prisma/security/generator";
import { computeRlsManifestDrift, listAllManifestTables, type RlsManifestDriftReport } from "../prisma/security/manifest-index";
import { explainTable } from "../prisma/security/explain";
import { TABLE_POLICIES, type PolicyDeclaration } from "../prisma/security/table-policies";
import { APP_RUNTIME_WITHHELD_PRIVILEGES, findHandWrittenAppRuntimeRevokes, listWithheldPrivileges } from "../prisma/security/withheld-privileges";
import { SEED_COVERAGE_EXEMPTIONS, SOFT_DELETE_COLUMNS } from "../prisma/seed/coverage-exemptions";
import { SEED_MINIMUM_ROWS } from "../prisma/seed/volume";
import { BackupLoginEnvSchema, backupLoginSql } from "./lib/backup-login";
import { EXIT_FAILED, EXIT_OK, PROCESS_OUTPUT, runCli, type CliCommand } from "./lib/cli";
import {
	buildMigrateDiffArgs,
	MIGRATE_DIFF_EXIT_DRIFT,
	MIGRATE_DIFF_EXIT_ERROR,
	MIGRATE_DIFF_EXIT_IN_SYNC,
	interpretMigrateDiffExitCode,
	MigrationDriftEnvSchema,
} from "./lib/migration-drift";
import {
	formatSeedCoverageReport,
	isCovered,
	listSchemaFileModelNames,
	schemaTablesFromDmmf,
	SeedCoverageAuditor,
	type SeedCoverageReport,
	type SeedCoverageSchema,
} from "@kit/seed-coverage";
import { BEGIN_READ_ONLY_AUDIT_SQL, parseSeedCoverageConnection, PgSeedCoverageCatalog } from "@kit/seed-coverage/pg";
import {
	diffSnapshots,
	formatDifferences,
	normalizeSection,
	parseSnapshot,
	parseSnapshotOptions,
	SecuritySnapshotSchema,
	serializeSnapshot,
	SNAPSHOT_QUERIES,
	sqlFilesOfListing,
	type SecuritySnapshot,
	type SnapshotRow,
	type SnapshotSection,
} from "./lib/security-snapshot";
import { benchmarkFixtureSql, formatBenchmark, overBudget, parseBenchmarkOptions, runBenchmark } from "./lib/rls-benchmark";
import { startThrowawayPostgres, THROWAWAY_POSTGRES_IMAGE, type CommandResult } from "./lib/throwaway-postgres";

const { out, err } = PROCESS_OUTPUT;

// The generated Prisma client is loaded only by the commands that read it (`import()` inside them):
// `schema` runs before `prisma generate` in `db:generate`, so it must work while no client exists yet
// (a fresh install, or one that re-created @prisma/client in a new store folder).

/** The generated client's `Prisma` namespace (model metadata). */
async function loadPrisma(): Promise<typeof PrismaNamespace> {
	const { Prisma } = await import("@prisma/client");
	return Prisma;
}
const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const prismaDir = resolve(apiDir, "prisma");
const schemaFile = resolve(prismaDir, "schema.prisma");

// ── schema ────────────────────────────────────────────────────────────────

/** The schema as `prisma format` writes it, so the file and a fresh run compare byte for byte. */
function formattedSchema(schema: string): string {
	const scratch = mkdtempSync(join(tmpdir(), "schema-engine-"));
	try {
		const file = join(scratch, "schema.prisma");
		writeFileSync(file, schema);
		execFileSync(join(apiDir, "node_modules", ".bin", "prisma"), ["format", "--schema", file], { cwd: apiDir, stdio: "ignore" });
		return readFileSync(file, "utf8");
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

/** A public package's model fragment (packages plan R4): the file its `./prisma` export names, resolved from the API. */
function readPackageFragment(packageName: string): string {
	return readFileSync(createRequire(join(apiDir, "package.json")).resolve(`${packageName}/prisma`), "utf8");
}

/**
 * Merges each `// @fragment <package>` region from the package's model fragment, then writes the base model's
 * fields into every `/// @extends BaseModel` model of prisma/schema.prisma (the managed blocks;
 * prisma/engine/schema-engine.ts) and formats the file. `--check` only verifies the file is already that way. The
 * db:* scripts run it before Prisma, so a new model needs only its own fields.
 */
function schema(args: readonly string[]): number {
	const current = readFileSync(schemaFile, "utf8");
	const applied = formattedSchema(applyBaseModel(applyFragments(current, readPackageFragment)));
	if (applied === current) {
		out("prisma/schema.prisma: every model carries the current base model.");
		return EXIT_OK;
	}
	if (args.includes("--check")) {
		err("prisma/schema.prisma is out of date with its base model — run `pnpm --filter @workspace/api db:schema`.");
		return EXIT_FAILED;
	}
	writeFileSync(schemaFile, applied);
	out("Wrote the base model into every model of prisma/schema.prisma.");
	return EXIT_OK;
}

// ── apply-security ────────────────────────────────────────────────────────

async function applySecurity(args: readonly string[]): Promise<number> {
	const env = readDatabaseToolEnv();
	await applyRowLevelSecurity(out, env.DATABASE_URL, { allowPolicyDrops: policyDropsAllowed(args, env.NODE_ENV) });
	return EXIT_OK;
}

// ── security-explain ──────────────────────────────────────────────────────

function securityExplain(args: readonly string[]): number {
	const [table] = args;
	const policiesByTable = new Map<string, readonly PolicyDeclaration[]>(Object.entries(TABLE_POLICIES));
	const withheldByTable = new Map<string, readonly WithheldPrivilege[] | undefined>(Object.entries(APP_RUNTIME_WITHHELD_PRIVILEGES));
	const policies = table === undefined ? undefined : policiesByTable.get(table);
	if (table === undefined || policies === undefined) {
		err(`Usage: pnpm db:security-explain <Table>  (a Prisma model, for example Membership)${table === undefined ? "" : `. Unknown table: ${table}`}`);
		return EXIT_FAILED;
	}
	for (const line of explainTable({ table, policies, withheld: withheldByTable.get(table) ?? [] })) {
		out(line);
	}
	return EXIT_OK;
}

// ── check-rls-manifest ────────────────────────────────────────────────────

/** Every `prisma/rls/*.sql` fragment, in name order. */
function readRlsSqlBundle(): string {
	const fragmentsDir = resolve(prismaDir, "rls");
	const fragments = existsSync(fragmentsDir)
		? readdirSync(fragmentsDir)
				.filter((name: string): boolean => name.endsWith(".sql"))
				.sort((left: string, right: string): number => left.localeCompare(right))
				.map((name: string): string => resolve(fragmentsDir, name))
		: [];
	return fragments.map((file: string): string => `${readFileSync(file, "utf8")}\n`).join("");
}

function formatSection(title: string, items: readonly string[]): string {
	return items.length === 0 ? "" : [`${title}:`, ...items.map((item: string): string => `  - ${item}`), ""].join("\n");
}

function hasManifestIssues(report: RlsManifestDriftReport): boolean {
	return [report.missingFromManifest, report.unknownManifestTables, report.tenantModelsMissingManifest, report.locationProfileMismatch, report.manifestNotInRlsSql].some(
		(items: readonly string[]): boolean => items.length > 0,
	);
}

/** Fails when the Prisma models, the RLS manifest (prisma/security/manifest-index.ts) and the RLS SQL disagree. */
function checkRlsManifest(): number {
	// Fails fast on apply-order / helper-dependency drift before the table scan.
	const applyPlan = buildRlsApplyPlan(apiDir, RLS_APPLY_LAYOUT);
	const rlsSql = readRlsSqlBundle();
	const prismaModels = parsePrismaSchemaModels(readFileSync(schemaFile, "utf8"));
	const manifestTables = listAllManifestTables();
	const rlsEnabledTables = collectRlsEnabledTableNames(rlsSql);
	const report = computeRlsManifestDrift({ prismaModels, manifestTables, rlsEnabledTables });
	const withheld = listWithheldPrivileges();
	const unknownWithheldTables = findUnknownWithheldPrivilegeTables(withheld, new Set(prismaModels.map((model) => model.tableName)));
	const handWrittenRevokes = findHandWrittenAppRuntimeRevokes(stripSqlComments(rlsSql));

	out("RLS manifest drift check");
	out(`  Apply plan: ${String(applyPlan.length)} files in RLS_APPLY_ORDER (helper dependencies OK)`);
	out(`  Prisma models: ${String(prismaModels.length)}`);
	out(`  Manifest tables: ${String(manifestTables.length)}`);
	out(`  RLS-enabled tables (sql scan): ${String(rlsEnabledTables.size)}`);
	out(`  Tables with withheld app_runtime privileges: ${String(withheld.length)}`);
	out("");

	const body = [
		formatSection("Tables in Prisma but missing from manifest", report.missingFromManifest),
		formatSection("Manifest entries with no Prisma model", report.unknownManifestTables),
		formatSection("Models with tenant_id missing from manifest", report.tenantModelsMissingManifest),
		formatSection("Location profile mismatches", report.locationProfileMismatch),
		formatSection("Manifest tables not found in RLS SQL enable list", report.manifestNotInRlsSql),
		formatSection("Withheld-privilege entries with no Prisma model (prisma/security/withheld-privileges.ts)", unknownWithheldTables),
		formatSection("Hand-written REVOKE … FROM app_runtime (undone by the blanket grant — declare the table in withheld-privileges.ts)", handWrittenRevokes),
	]
		.filter((section: string): boolean => section.length > 0)
		.join("\n");
	if (body.length > 0) {
		out(body);
	}
	if (hasManifestIssues(report) || unknownWithheldTables.length > 0 || handWrittenRevokes.length > 0) {
		err("RLS manifest drift detected — update prisma/security (manifest-index.ts, table-policies.ts), then run db:security");
		return EXIT_FAILED;
	}
	out("No RLS manifest drift detected.");
	return EXIT_OK;
}

// ── generate-security / check-security ────────────────────────────────────

/**
 * The security SQL the TypeScript in prisma/security renders now. The system-operation registry is loaded
 * here, not at the top: it reads the generated Prisma client (`Prisma.ModelName`), which `db:schema` must
 * run without.
 */
async function renderCurrentSecurityFiles(): Promise<GeneratedFile[]> {
	const { SYSTEM_OPERATIONS } = await import("../src/prisma/system-operation.registry");
	return renderSecurityArtifacts({ operations: SYSTEM_OPERATIONS, ...schemaSecurityTables(readFileSync(schemaFile, "utf8")) });
}

/** The committed text of a generated file, or undefined when it does not exist yet. */
function readCommitted(path: string): string | undefined {
	const file = resolve(apiDir, path);
	return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

/** Writes prisma/rls/*.sql from prisma/security; run after changing any of it, then commit both. */
async function generateSecurity(): Promise<number> {
	const files = await renderCurrentSecurityFiles();
	const stale = new Set(findStaleGeneratedFiles(files, readCommitted));
	for (const file of files) {
		writeFileSync(resolve(apiDir, file.path), file.sql);
		out(`${stale.has(file.path) ? "Wrote" : "Unchanged"} ${file.path}`);
	}
	return EXIT_OK;
}

/** Fails when the committed prisma/rls/*.sql differs from what prisma/security renders (CI runs it; it writes nothing). */
async function checkSecurity(): Promise<number> {
	const stale = findStaleGeneratedFiles(await renderCurrentSecurityFiles(), readCommitted);
	if (stale.length > 0) {
		err(`Stale generated security SQL: ${stale.join(", ")}. Run \`pnpm --filter @workspace/api db:generate-security\` and commit the result.`);
		return EXIT_FAILED;
	}
	out("The committed security SQL matches prisma/security.");
	return EXIT_OK;
}

// ── check-drift ───────────────────────────────────────────────────────────

/**
 * Fails when prisma/migrations does not produce exactly prisma/schema.prisma. Needs DATABASE_URL (read by
 * prisma.config.ts) and SHADOW_DATABASE_URL (a dedicated, throwaway database). Exit 0 in sync, 2 drift,
 * 1 configuration or Prisma error.
 */
function checkDrift(): number {
	const env = MigrationDriftEnvSchema.safeParse(process.env);
	if (!env.success) {
		err(`Migration drift check: invalid environment\n${env.error.issues.map((issue): string => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n")}`);
		return MIGRATE_DIFF_EXIT_ERROR;
	}
	const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
	const args = buildMigrateDiffArgs({ migrationsDir: resolve(prismaDir, "migrations"), schemaFile });
	const result = spawnSync(process.execPath, [prismaCli, ...args], { cwd: apiDir, stdio: "inherit" });
	if (result.error !== undefined) {
		err(`Migration drift check: could not start the Prisma CLI: ${result.error.message}`);
		return MIGRATE_DIFF_EXIT_ERROR;
	}
	switch (interpretMigrateDiffExitCode(result.status)) {
		case "in-sync":
			out("No migration drift: prisma/migrations reproduces prisma/schema.prisma exactly.");
			return MIGRATE_DIFF_EXIT_IN_SYNC;
		case "drift":
			err(
				"Migration drift detected: the SQL above is what prisma/migrations is missing. Create a forward migration with `pnpm db:migrate:create --name <change>` (never edit an applied migration).",
			);
			return MIGRATE_DIFF_EXIT_DRIFT;
		case "error":
			err("Migration drift check failed: `prisma migrate diff` exited with an error (see output above).");
			return MIGRATE_DIFF_EXIT_ERROR;
	}
}

// ── check-seed-coverage ───────────────────────────────────────────────────

/** Where this API keeps what the generic report names (the checker is `@kit/seed-coverage`). */
const SEED_COVERAGE_FIX_HINT =
	"Extend prisma/seed (docs/technical/database.md → Seed coverage); exemptions: prisma/seed/coverage-exemptions.ts; minimum rows: prisma/seed/volume.ts (SEED_MINIMUM_ROWS).";

async function auditSeedCoverage(databaseUrl: string, schemaTables: SeedCoverageSchema): Promise<SeedCoverageReport> {
	const connection = parseSeedCoverageConnection(databaseUrl);
	const pool = new Pool({ connectionString: connection.connectionString, max: 1 });
	try {
		const client = await pool.connect();
		try {
			for (const statement of BEGIN_READ_ONLY_AUDIT_SQL) {
				await client.query(statement);
			}
			return await new SeedCoverageAuditor({
				catalog: new PgSeedCoverageCatalog(client, connection.schemaName),
				schema: schemaTables,
				exemptions: SEED_COVERAGE_EXEMPTIONS,
				minimumRows: SEED_MINIMUM_ROWS,
				softDeleteColumns: SOFT_DELETE_COLUMNS,
			}).audit();
		} finally {
			await client.query("ROLLBACK");
			client.release();
		}
	} finally {
		await pool.end();
	}
}

/**
 * Run right after `pnpm db:seed`: fails when a table has no rows, a nullable column is NULL in every
 * row, or an enum value appears in no row of its column, unless prisma/seed/coverage-exemptions.ts lists
 * it with a reason; and when a table holds fewer rows than SEED_MINIMUM_ROWS (P-07). Reads with DATABASE_URL inside a
 * READ ONLY transaction with `row_security = off`, so it never writes and never sees an RLS-filtered view.
 */
async function checkSeedCoverage(): Promise<number> {
	const report = await auditSeedCoverage(getDatabaseUrl(), {
		tables: schemaTablesFromDmmf((await loadPrisma()).dmmf.datamodel.models),
		schemaFileModelNames: listSchemaFileModelNames(readFileSync(schemaFile, "utf8")),
	});
	const text = formatSeedCoverageReport(report);
	if (isCovered(report)) {
		out(text);
		return EXIT_OK;
	}
	err(text);
	err(SEED_COVERAGE_FIX_HINT);
	return EXIT_FAILED;
}

// ── security-snapshot ─────────────────────────────────────────────────────

/** Runs a command to completion, capturing its output. */
function captureCommand(command: string, args: readonly string[]): CommandResult {
	const result = spawnSync(command, args, { cwd: apiDir, encoding: "utf8" });
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

async function sleep(milliseconds: number): Promise<void> {
	await new Promise<void>((resolveSleep) => {
		setTimeout(resolveSleep, milliseconds);
	});
}

/** The `prisma/rls/*.sql` of a git ref, read from git (the working tree is not touched), in apply order. */
function sqlScriptsAtRef(ref: string): SqlScript[] {
	const listing = captureCommand("git", ["ls-tree", "--name-only", ref, "prisma/rls/"]);
	if (listing.status !== 0) {
		throw new Error(`git ls-tree ${ref} failed: ${listing.stderr.trim()}`);
	}
	return sqlFilesOfListing(listing.stdout).map((path: string): SqlScript => {
		const shown = captureCommand("git", ["show", `${ref}:./${path}`]);
		if (shown.status !== 0) {
			throw new Error(`git show ${ref}:${path} failed: ${shown.stderr.trim()}`);
		}
		return { path: `${ref}:${path}`, sql: shown.stdout };
	});
}

/** Reads every catalog section of the database at `databaseUrl`. */
async function readSecuritySnapshot(databaseUrl: string): Promise<SecuritySnapshot> {
	const pool = new Pool({ connectionString: databaseUrl, max: 1 });
	try {
		const sections: [SnapshotSection, SnapshotRow[]][] = [];
		for (const query of SNAPSHOT_QUERIES) {
			const result = await pool.query(query.sql);
			sections.push([query.section, normalizeSection(query, result.rows)]);
		}
		return SecuritySnapshotSchema.parse(Object.fromEntries(sections));
	} finally {
		await pool.end();
	}
}

/**
 * Builds a fresh database in a throwaway PostgreSQL container — every migration, then (with
 * `--upgrade-from <ref>`) the security SQL of an older release, then today's `db:apply-security` — and
 * writes what the catalog then enforces to `--out`. With `--compare <file>` it fails unless the two match.
 */
async function securitySnapshot(args: readonly string[]): Promise<number> {
	const options = parseSnapshotOptions(args);
	const server = await startThrowawayPostgres(captureCommand, sleep);
	try {
		out(`Throwaway PostgreSQL ready (${THROWAWAY_POSTGRES_IMAGE}). Applying migrations ...`);
		const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
		const migrate = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
			cwd: apiDir,
			stdio: "inherit",
			env: { ...process.env, DATABASE_URL: server.databaseUrl },
		});
		if (migrate.status !== 0) {
			err("prisma migrate deploy failed against the throwaway database.");
			return EXIT_FAILED;
		}
		if (options.upgradeFrom !== undefined) {
			out(`Applying the security SQL of ${options.upgradeFrom} first ...`);
			await runSqlScripts(server.databaseUrl, sqlScriptsAtRef(options.upgradeFrom), out);
		}
		// A throwaway database: replacing an older release's policies is the point of --upgrade-from.
		await applyRowLevelSecurity(out, server.databaseUrl, { allowPolicyDrops: true });
		const snapshot = await readSecuritySnapshot(server.databaseUrl);
		writeFileSync(resolve(process.cwd(), options.out), serializeSnapshot(snapshot));
		out(`Wrote ${options.out}`);
		if (options.compare === undefined) {
			return EXIT_OK;
		}
		const differences = diffSnapshots(parseSnapshot(readFileSync(resolve(process.cwd(), options.compare), "utf8")), snapshot);
		out(`Compared with ${options.compare}:\n${formatDifferences(differences)}`);
		return differences.length === 0 ? EXIT_OK : EXIT_FAILED;
	} finally {
		server.stop();
	}
}

// ── security-benchmark ────────────────────────────────────────────────────

/**
 * What the permission-level row-level security costs at volume, in a throwaway PostgreSQL container: every migration,
 * the security SQL, `--rows` generated sales; each query timed as the superuser and as a member under RLS.
 */
async function securityBenchmark(args: readonly string[]): Promise<number> {
	const options = parseBenchmarkOptions(args);
	const server = await startThrowawayPostgres(captureCommand, sleep);
	try {
		out(`Throwaway PostgreSQL ready (${THROWAWAY_POSTGRES_IMAGE}). Applying migrations ...`);
		const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
		const migrate = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
			cwd: apiDir,
			stdio: "inherit",
			env: { ...process.env, DATABASE_URL: server.databaseUrl },
		});
		if (migrate.status !== 0) {
			err("prisma migrate deploy failed against the throwaway database.");
			return EXIT_FAILED;
		}
		await applyRowLevelSecurity(out, server.databaseUrl, { allowPolicyDrops: true });
		const pool = new Pool({ connectionString: server.databaseUrl, max: 1 });
		try {
			out(`Generating ${String(options.rows)} sales ...`);
			await pool.query(benchmarkFixtureSql(options.rows));
			const results = await runBenchmark(pool, options.runs);
			out(`Median of ${String(options.runs)} runs each:\n${formatBenchmark(results)}`);
			const slow = overBudget(results, options.maxOverhead);
			if (slow.length > 0) {
				err(`Over the ×${String(options.maxOverhead)} budget: ${slow.map((result) => result.name).join("; ")}`);
				return EXIT_FAILED;
			}
			return EXIT_OK;
		} finally {
			await pool.end();
		}
	} finally {
		server.stop();
	}
}

// ── provision-backup-login ────────────────────────────────────────────────

/**
 * Creates or updates the backup's LOGIN role named in BACKUP_DATABASE_URL, connecting as DATABASE_URL
 * (a role allowed to create roles). Run after `db:apply-security`, which creates the `app_backup` group.
 */
async function provisionBackupLogin(): Promise<number> {
	// BACKUP_DATABASE_URL is parsed into the login and password this command creates (not the API's own setting).
	const env = BackupLoginEnvSchema.safeParse(process.env);
	if (!env.success) {
		err(`Backup login: set BACKUP_DATABASE_URL (${env.error.issues.map((issue): string => issue.message).join("; ")})`);
		return EXIT_FAILED;
	}
	const { login, password } = env.data.BACKUP_DATABASE_URL;
	const pool = new Pool({ connectionString: getDatabaseUrl(), max: 1 });
	const client = await pool.connect();
	try {
		for (const statement of backupLoginSql(login, client.escapeLiteral(password))) {
			await client.query(statement);
		}
	} finally {
		client.release();
		await pool.end();
	}
	out(`Backup login ${login} is ready: a member of app_backup (read only) with BYPASSRLS.`);
	return EXIT_OK;
}

// ── entry ─────────────────────────────────────────────────────────────────

const DB_COMMANDS: ReadonlyMap<string, CliCommand> = new Map<string, CliCommand>([
	["schema", { summary: "Write the base model into every model of prisma/schema.prisma (--check: verify only)", run: schema }],
	["generate-security", { summary: "Write prisma/rls/*.sql (roles, functions, triggers, policies, grants) from the TypeScript in prisma/security", run: generateSecurity }],
	["check-security", { summary: "Fail when the committed prisma/rls/*.sql differs from what prisma/security generates", run: checkSecurity }],
	["apply-security", { summary: "Apply the generated security SQL, withheld privileges, data-change capture and row audit triggers", run: applySecurity }],
	["security-benchmark", { summary: "What row-level security costs at volume, in a throwaway database ([--rows N] [--runs N] [--max-overhead X])", run: securityBenchmark }],
	["security-explain", { summary: "Who may read and write a table, in plain words, from the security declarations (<Table>)", run: securityExplain }],
	["check-rls-manifest", { summary: "Fail when the Prisma models, the RLS manifest and the RLS SQL disagree", run: checkRlsManifest }],
	["check-drift", { summary: "Fail when prisma/migrations does not reproduce prisma/schema.prisma", run: checkDrift }],
	["check-seed-coverage", { summary: "Fail when a table, nullable column or enum value of the seeded database is empty, or a volume table is short", run: checkSeedCoverage }],
	["provision-backup-login", { summary: "Create or update the backup's own login (BACKUP_DATABASE_URL) in the app_backup group", run: provisionBackupLogin }],
	["security-snapshot", { summary: "What a fresh database enforces, as JSON (--out <file> [--compare <file>] [--upgrade-from <ref>])", run: securitySnapshot }],
]);

process.exitCode = await runCli("db", DB_COMMANDS, process.argv.slice(2));
