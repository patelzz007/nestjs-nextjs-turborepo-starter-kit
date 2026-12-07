// The tenant boundary is proven, not just present (ADR 098, tenant isolation plan A.3): a deliberately broad
// permissive policy (`USING (true)`) planted on every tenant table — the mistake the boundary exists to survive —
// still leaks nothing of tenant B to a session bound to tenant A. The control takes one table's boundary away and
// shows the planted policy then does leak, so the sweep cannot pass by proving nothing. Every change is DDL inside
// one transaction that is rolled back.
import { randomUUID } from "node:crypto";

import { LIST_SLOT_INDEX } from "@workspace/shared";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getApiConfig } from "../../src/config/api-config";
import { TypedConfigService } from "../../src/config/typed-config.service";
import { PrismaService } from "../../src/prisma/prisma.service";
import { seedTwoTenantFixture, TWO_TENANT_FIXTURE } from "../support/two-tenant-fixture";

const ids = TWO_TENANT_FIXTURE;
const DATABASE_URL: string = getApiConfig().database.url;

/** The planted mistake's name: one permissive policy that admits every row to the runtime role. */
const PLANTED_POLICY = "mutation_admit_everything";

/** The table the control removes the boundary from (any tenant table with tenant B rows does). */
const CONTROL_TABLE = "WebhookEndpoint";

async function inRolledBackTransaction(pool: Pool, run: (client: PoolClient) => Promise<void>): Promise<void> {
	const client = await pool.connect();
	try {
		await client.query("BEGIN");
		await run(client);
	} finally {
		await client.query("ROLLBACK");
		client.release();
	}
}

async function asSuperuser(client: PoolClient): Promise<void> {
	await client.query("RESET ROLE");
}

async function asTenantAOwner(client: PoolClient): Promise<void> {
	await client.query("RESET ROLE");
	await client.query("SET LOCAL ROLE app_runtime");
	await client.query("SELECT set_config('app.rls_bypass', 'false', true), set_config('app.current_tenant_id', $1, true), set_config('app.current_user_id', $2, true)", [
		ids.tenantA,
		ids.userAOwner,
	]);
}

async function tenantTables(client: PoolClient): Promise<readonly string[]> {
	const result = await client.query<{ table: string }>(
		`SELECT c.table_name AS table FROM information_schema.columns c
		 JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
		 WHERE c.table_schema = 'public' AND c.column_name = 'tenantId' ORDER BY c.table_name`,
	);
	return result.rows.map((row) => row.table);
}

async function plantEverywhere(client: PoolClient, tables: readonly string[]): Promise<void> {
	await asSuperuser(client);
	for (const table of tables) {
		await client.query(`CREATE POLICY ${PLANTED_POLICY} ON public."${table}" AS PERMISSIVE FOR ALL TO app_runtime USING (true) WITH CHECK (true)`);
	}
}

async function tenantBRowsSeen(client: PoolClient, table: string): Promise<number> {
	const result = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM public."${table}" WHERE "tenantId" = $1`, [ids.tenantB]);
	return result.rows[LIST_SLOT_INDEX.first]?.count ?? 0;
}

/** The boundary policy's name on `table` (`WebhookEndpoint` → `webhook_endpoint_tenant_boundary`). */
function boundaryOf(table: string): string {
	return `${table.replace(/(?<lower>[a-z0-9])(?<upper>[A-Z])/g, "$<lower>_$<upper>").toLowerCase()}_tenant_boundary`;
}

describe("the tenant boundary survives a broad permissive policy on every tenant table (mutation test)", () => {
	const prisma = new PrismaService(new TypedConfigService(getApiConfig()));
	let pool: Pool;

	beforeAll(async () => {
		await prisma.ensureConnected();
		await seedTwoTenantFixture(prisma);
		pool = new Pool({ connectionString: DATABASE_URL });
	});

	afterAll(async () => {
		await pool.end();
		await prisma.$disconnect();
	});

	it("shows a session bound to tenant A none of tenant B's rows, though a planted policy admits every row", async () => {
		await inRolledBackTransaction(pool, async (client) => {
			const tables = await tenantTables(client);
			await plantEverywhere(client, tables);
			await asTenantAOwner(client);
			const leaks: string[] = [];
			for (const table of tables) {
				const seen = await tenantBRowsSeen(client, table);
				if (seen > 0) {
					leaks.push(`${table}: ${String(seen)} tenant B row(s)`);
				}
			}
			expect(leaks).toStrictEqual([]);
		});
	});

	it("refuses, under the planted policy, a write of tenant B's row by a session bound to tenant A", async () => {
		await inRolledBackTransaction(pool, async (client) => {
			await plantEverywhere(client, [CONTROL_TABLE]);
			await asTenantAOwner(client);
			await client.query("SAVEPOINT attempt");
			const refused = await client
				.query(
					`INSERT INTO public."WebhookEndpoint" (id, "tenantId", url, "eventTypes", "secretCiphertext", "secretHint", "createdByUserId")
					 VALUES ($1, $2, 'https://example.com/mutation', ARRAY['reward.redeemed']::varchar[], 'ciphertext', 'abcd', $3)`,
					[randomUUID(), ids.tenantB, ids.userAOwner],
				)
				.then(
					(): boolean => false,
					(): boolean => true,
				);
			await client.query("ROLLBACK TO SAVEPOINT attempt");
			expect(refused).toBe(true);
		});
	});

	it("leaks once the boundary is taken away (the control: the planted policy really is a leak)", async () => {
		await inRolledBackTransaction(pool, async (client) => {
			await plantEverywhere(client, [CONTROL_TABLE]);
			await asTenantAOwner(client);
			expect(await tenantBRowsSeen(client, CONTROL_TABLE)).toBe(0);
			await asSuperuser(client);
			await client.query(`DROP POLICY ${boundaryOf(CONTROL_TABLE)} ON public."${CONTROL_TABLE}"`);
			await asTenantAOwner(client);
			expect(await tenantBRowsSeen(client, CONTROL_TABLE)).toBeGreaterThan(0);
		});
	});
});
