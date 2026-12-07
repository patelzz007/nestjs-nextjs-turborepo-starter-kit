import { randomUUID } from "node:crypto";
import { PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";

import { type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminTenantInviteCreatedResponseSchema, API_VERSION_PREFIX } from "@workspace/shared";

import { getApiConfig } from "../src/config/api-config";
import { createE2eApp, login, type LoginResult, mutationHeaders, parseSuccessEnvelope } from "./e2e-helpers";

const DATABASE_URL: string = getApiConfig().database.url;

/**
 * Every tenant lifecycle event carries the correlation id of the request
 * that caused it (`TenantLifecycleEventRecorder` reads it from the
 * transaction), so an operator can go from a lifecycle row to the request's
 * logs and audit entry.
 */
describe("Tenant lifecycle event correlation (e2e)", () => {
	let app: NestFastifyApplication;
	let pool: Pool;
	let superAdmin: LoginResult;
	const runId = randomUUID().slice(0, 8);
	const correlationId = `e2e-lifecycle-${runId}`;
	const createdTenantIds: string[] = [];

	beforeAll(async () => {
		app = await createE2eApp();
		pool = new Pool({ connectionString: DATABASE_URL });
		superAdmin = await login(app, PLATFORM_ACCOUNTS.superAdmin.email, PLATFORM_ACCOUNTS.superAdmin.password, "admin");
	});

	afterAll(async () => {
		// Soft delete, like the app: the tenant and its audit trail stay as history.
		await pool.query(`UPDATE public."Tenant" SET "isDeleted" = true, "deletedAt" = $2 WHERE id = ANY($1::text[])`, [createdTenantIds, Date.now()]);
		await pool.end();
		await app.close();
	});

	it("stamps the request's X-Correlation-Id on the PROVISIONING event of a platform invite", async () => {
		const response = await app.inject({
			method: "POST",
			url: `${API_VERSION_PREFIX}/admin/tenants/invites`,
			headers: mutationHeaders({
				cookie: `adminAccessToken=${superAdmin.accessToken}; adminRefreshToken=${superAdmin.refreshToken}`,
				"x-client-type": "admin",
				"x-correlation-id": correlationId,
			}),
			payload: {
				email: `owner.${runId}@lifecycle.example.com`,
				displayName: "Lifecycle Correlation Cafe",
				slug: `e2e-lifecycle-${runId}`,
				city: "KUALA_LUMPUR",
				category: "cafe",
			},
		});

		expect(response.statusCode, response.body).toBe(201);
		expect(response.headers["x-correlation-id"]).toBe(correlationId);
		const { tenantId } = parseSuccessEnvelope(response, AdminTenantInviteCreatedResponseSchema).data;
		createdTenantIds.push(tenantId);

		const events = await pool.query<{ toState: string; correlationId: string | null }>(
			`SELECT "toState" AS "toState", "correlationId" AS "correlationId" FROM public."TenantLifecycleEvent" WHERE "tenantId" = $1`,
			[tenantId],
		);
		expect(events.rows).toEqual([{ toState: "PROVISIONING", correlationId }]);
	});
});
