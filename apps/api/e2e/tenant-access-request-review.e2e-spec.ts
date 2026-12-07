import { randomUUID } from "node:crypto";
import { DEMO_CUSTOMERS, MERCHANT_ACCOUNTS } from "@workspace/demo-accounts";

import { type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API_VERSION_PREFIX, ApiErrorResponseSchema } from "@workspace/shared";

import { TENANT_SEED_IDS, TENANT_SEED_SLUGS } from "../prisma/seed/tenants";
import { getApiConfig } from "../src/config/api-config";
import { TENANT_MEMBERSHIP_ERROR_CODES } from "../src/contexts/tenancy/domain/errors/tenants.errors";
import { createE2eApp, login, type InjectResponse, type LoginResult, mutationHeaders } from "./e2e-helpers";

const DATABASE_URL: string = getApiConfig().database.url;
const ORG_PATH = `${API_VERSION_PREFIX}/tenants/${TENANT_SEED_SLUGS.kl}`;
const ORG_ID = TENANT_SEED_IDS.klTenant;
const APPROVED_REQUESTER_EMAIL = DEMO_CUSTOMERS.grace.email;
const REJECTED_REQUESTER_EMAIL = DEMO_CUSTOMERS.frank.email;

type Row = Record<string, string | number | boolean | null>;

/**
 * Reviewing a tenant access request: the PENDING → APPROVED/REJECTED
 * compare-and-set runs as the `tenant.access_request.review` system
 * operation, so `TenantAccessRequest` must carry an UPDATE policy for
 * it — otherwise the claim matches no row and every review answers 409
 * "already reviewed" without approving anything.
 */
describe("Tenant access request review (e2e)", () => {
	let app: NestFastifyApplication;
	let pool: Pool;
	let owner: LoginResult;
	let approvedRequesterId: string;
	let rejectedRequesterId: string;
	const approvedRequestId = randomUUID();
	const rejectedRequestId = randomUUID();

	async function query(sql: string, values: readonly (string | number | boolean | null)[] = []): Promise<readonly Row[]> {
		return (await pool.query<Row>(sql, [...values])).rows;
	}

	async function userIdOf(email: string): Promise<string> {
		const [row] = await query(`SELECT id FROM public."User" WHERE email = $1`, [email]);
		if (row === undefined) {
			throw new Error(`Seed user ${email} is missing — run pnpm db:seed`);
		}
		return String(row.id);
	}

	async function removeFixtures(): Promise<void> {
		const userIds = `{${approvedRequesterId},${rejectedRequesterId}}`;
		await query(
			`DELETE FROM public."MembershipLocationScope" WHERE "membershipId" IN (
         SELECT id FROM public."Membership" WHERE "tenantId" = $1 AND "userId" = ANY($2::text[]))`,
			[ORG_ID, userIds],
		);
		await query(`DELETE FROM public."Membership" WHERE "tenantId" = $1 AND "userId" = ANY($2::text[])`, [ORG_ID, userIds]);
		await query(`DELETE FROM public."TenantAccessRequest" WHERE "tenantId" = $1 AND "userId" = ANY($2::text[])`, [ORG_ID, userIds]);
	}

	function review(requestId: string, payload: object): Promise<InjectResponse> {
		return app.inject({
			method: "POST",
			url: `${ORG_PATH}/access-requests/${requestId}/review`,
			headers: mutationHeaders({ cookie: `merchantAccessToken=${owner.accessToken}; merchantRefreshToken=${owner.refreshToken}`, "x-client-type": "merchant" }),
			payload,
		});
	}

	beforeAll(async () => {
		app = await createE2eApp();
		pool = new Pool({ connectionString: DATABASE_URL });
		approvedRequesterId = await userIdOf(APPROVED_REQUESTER_EMAIL);
		rejectedRequesterId = await userIdOf(REJECTED_REQUESTER_EMAIL);
		await removeFixtures();
		await query(`INSERT INTO public."TenantAccessRequest" (id, "tenantId", "userId", status, message) VALUES ($1, $2, $3, 'PENDING', 'E2E: please add me')`, [
			approvedRequestId,
			ORG_ID,
			approvedRequesterId,
		]);
		await query(`INSERT INTO public."TenantAccessRequest" (id, "tenantId", "userId", status, message) VALUES ($1, $2, $3, 'PENDING', 'E2E: please add me')`, [
			rejectedRequestId,
			ORG_ID,
			rejectedRequesterId,
		]);
		owner = await login(app, MERCHANT_ACCOUNTS.klOwner.email, MERCHANT_ACCOUNTS.klOwner.password, "merchant");
	});

	afterAll(async () => {
		await removeFixtures();
		await pool.end();
		await app.close();
	});

	it("approves a pending request: request APPROVED and an ACTIVE membership with the granted role and scope", async () => {
		const response = await review(approvedRequestId, { approve: true, role: "CASHIER", locationScopeType: "SELECTED", locationIds: [TENANT_SEED_IDS.klLocation] });

		expect(response.statusCode, response.body).toBe(201);
		const [request] = await query(`SELECT status, "reviewedAt" IS NOT NULL AS reviewed FROM public."TenantAccessRequest" WHERE id = $1`, [approvedRequestId]);
		expect(request).toEqual({ status: "APPROVED", reviewed: true });
		const memberships = await query(
			`SELECT m.role, m.status, s."scopeType", s."locationId"
         FROM public."Membership" m
         JOIN public."MembershipLocationScope" s ON s."membershipId" = m.id
        WHERE m."tenantId" = $1 AND m."userId" = $2 AND m."isDeleted" = false`,
			[ORG_ID, approvedRequesterId],
		);
		expect(memberships).toEqual([{ role: "CASHIER", status: "ACTIVE", scopeType: "SELECTED", locationId: TENANT_SEED_IDS.klLocation }]);
	});

	it("rejects a pending request without creating a membership", async () => {
		const response = await review(rejectedRequestId, { approve: false });

		expect(response.statusCode, response.body).toBe(201);
		const [request] = await query(`SELECT status FROM public."TenantAccessRequest" WHERE id = $1`, [rejectedRequestId]);
		expect(request).toEqual({ status: "REJECTED" });
		expect(await query(`SELECT 1 FROM public."Membership" WHERE "tenantId" = $1 AND "userId" = $2`, [ORG_ID, rejectedRequesterId])).toHaveLength(0);
	});

	it("answers 409 for a request that was already reviewed", async () => {
		const response = await review(approvedRequestId, { approve: false });

		expect(response.statusCode, response.body).toBe(409);
		expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe(TENANT_MEMBERSHIP_ERROR_CODES.accessRequestAlreadyReviewed);
	});
});
