// The Go security doctor (apps/security-doctor, tenant isolation plan B.7a) on this worker's throwaway database:
//   - healthy, with the active two-tenant probe over every tenant table (B.8: every push runs it),
//   - its own integration tests, held to 100% statement coverage,
//   - parity with the API's boot proof: on each deliberately broken database, both name the same subjects (B.1–B.4),
//     so the TypeScript and the Go checks cannot drift apart.
// Every breakage is committed (the doctor reads through its own connection) and undone in a `finally`.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { getApiConfig } from "../../src/config/api-config";
import { TypedConfigService } from "../../src/config/typed-config.service";
import { APPLICATION_TABLES, evaluateRuntimeRoleProof, RuntimeRoleCatalog } from "../../src/platform/infrastructure/database/runtime-role-proof";
import { PrismaService } from "../../src/prisma/prisma.service";
import { DEFAULT_DATABASE_ROLE } from "../../src/prisma/system-operation.registry";
import { seedTwoTenantFixture, TWO_TENANT_FIXTURE } from "../support/two-tenant-fixture";

const DATABASE_URL: string = getApiConfig().database.url;
const doctorDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "security-doctor");
const manifestPath = path.resolve(doctorDir, "..", "api", "prisma", "rls", "manifest.json");

/** A doctor run can take a few seconds (it reads every tenant table twice). */
const DOCTOR_TIMEOUT_MS = 120_000;
/** The Go integration tests build the binary and probe the database: allow them a couple of minutes. */
const GO_TESTS_TIMEOUT_MS = 300_000;
/** The doctor's exit codes (apps/security-doctor/internal/report). */
const EXIT_HEALTHY = 0;
const EXIT_FINDINGS = 1;

const DoctorReportSchema = z.object({
	healthy: z.boolean(),
	findings: z.array(z.object({ check: z.string(), severity: z.string(), subject: z.string(), problem: z.string() })),
	warnings: z.array(z.object({ check: z.string(), subject: z.string() })),
});

/** The connection string without Prisma's `?schema=` parameter, which libpq (and pgx) refuse. */
function libpqUrl(url: string): string {
	const parsed = new URL(url);
	parsed.searchParams.delete("schema");
	return parsed.toString();
}

/** One deliberately broken database: how to break it and how to put it back. */
interface Breakage {
	readonly name: string;
	readonly breakSql: readonly string[];
	readonly restoreSql: readonly string[];
}

const BREAKAGES: readonly Breakage[] = [
	{
		name: "a granted TRUNCATE (B.3)",
		breakSql: ['GRANT TRUNCATE ON public."Reward" TO app_runtime'],
		restoreSql: ['REVOKE TRUNCATE ON public."Reward" FROM app_runtime'],
	},
	{
		name: "a membership of a BYPASSRLS role (B.1)",
		breakSql: ["CREATE ROLE doctor_parity_escape NOLOGIN BYPASSRLS", "GRANT doctor_parity_escape TO app_retention"],
		restoreSql: ["REVOKE doctor_parity_escape FROM app_retention", "DROP ROLE doctor_parity_escape"],
	},
	{
		name: "a table owned by an application role (B.2)",
		breakSql: ['ALTER TABLE public."RewardImage" OWNER TO app_erasure'],
		restoreSql: ['ALTER TABLE public."RewardImage" OWNER TO CURRENT_USER'],
	},
	{
		name: "a dropped tenant boundary (B.4)",
		breakSql: ['ALTER POLICY webhook_endpoint_tenant_boundary ON public."WebhookEndpoint" RENAME TO doctor_parity_renamed'],
		restoreSql: ['ALTER POLICY doctor_parity_renamed ON public."WebhookEndpoint" RENAME TO webhook_endpoint_tenant_boundary'],
	},
];

describe("The security doctor on a throwaway database (B.7a, B.8)", () => {
	const prisma = new PrismaService(new TypedConfigService(getApiConfig()));
	let pool: Pool;
	let doctor: string;

	beforeAll(async () => {
		await prisma.ensureConnected();
		await seedTwoTenantFixture(prisma);
		pool = new Pool({ connectionString: DATABASE_URL });
		doctor = path.join(mkdtempSync(path.join(tmpdir(), "security-doctor-e2e-")), "security-doctor");
		execFileSync("go", ["build", "-o", doctor, "."], { cwd: doctorDir, stdio: "inherit" });
	}, GO_TESTS_TIMEOUT_MS);

	afterAll(async () => {
		await pool.end();
		await prisma.$disconnect();
	});

	function runDoctor(args: readonly string[]): { readonly status: number | null; readonly report: z.output<typeof DoctorReportSchema> } {
		const result = spawnSync(doctor, ["--manifest", manifestPath, "--json", ...args], {
			// The API's own DATABASE_URL, `?schema=public` and all, exactly as the release passes it.
			env: { ...process.env, DATABASE_URL },
			encoding: "utf8",
			timeout: DOCTOR_TIMEOUT_MS,
		});
		return { status: result.status, report: DoctorReportSchema.parse(JSON.parse(result.stdout)) };
	}

	it("finds the database healthy, with every tenant table probed through the runtime role", () => {
		const { status, report } = runDoctor(["--active", "--tenant-a", TWO_TENANT_FIXTURE.tenantA, "--tenant-b", TWO_TENANT_FIXTURE.tenantB]);
		expect(report.findings).toStrictEqual([]);
		expect(report.warnings).toStrictEqual([]);
		expect(status).toBe(EXIT_HEALTHY);
	});

	it(
		"passes its own integration tests at 100% statement coverage",
		() => {
			const result = spawnSync("sh", ["scripts/test.sh", "integration"], {
				cwd: doctorDir,
				env: { ...process.env, SECURITY_DOCTOR_TEST_DATABASE_URL: libpqUrl(DATABASE_URL) },
				encoding: "utf8",
				timeout: GO_TESTS_TIMEOUT_MS,
			});
			expect(result.stderr, result.stdout).not.toContain("Below 100%");
			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(EXIT_HEALTHY);
		},
		GO_TESTS_TIMEOUT_MS,
	);

	for (const breakage of BREAKAGES) {
		it(`names the same subjects as the API's boot proof on ${breakage.name}`, async () => {
			for (const statement of breakage.breakSql) {
				await pool.query(statement);
			}
			try {
				const proof = evaluateRuntimeRoleProof(await new RuntimeRoleCatalog(prisma).read(DEFAULT_DATABASE_ROLE, APPLICATION_TABLES));
				const { status, report } = runDoctor([]);
				const doctorSubjects = report.findings.filter((found) => ["B.1", "B.2", "B.3", "B.4"].includes(found.check)).map((found) => found.subject);
				expect(proof.length, "the boot proof must see the breakage").toBeGreaterThan(0);
				expect(doctorSubjects.toSorted()).toStrictEqual(proof.map((failure) => failure.subject).toSorted());
				expect(status).toBe(EXIT_FINDINGS);
			} finally {
				for (const statement of breakage.restoreSql) {
					await pool.query(statement);
				}
			}
		});
	}
});
