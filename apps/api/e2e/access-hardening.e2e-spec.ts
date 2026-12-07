import { Pool } from "pg";
import { DEMO_CUSTOMERS, MERCHANT_ACCOUNTS, PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";
import { type NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIST_SLOT_INDEX, API_VERSION_PREFIX, ApiErrorResponseSchema, RewardClaimQrResponseSchema } from "@workspace/shared";

import { TENANT_SEED_IDS, TENANT_SEED_SLUGS } from "../prisma/seed/tenants";
import { REWARD_SEED_IDS } from "../prisma/seed/rewards";
import { getApiConfig } from "../src/config/api-config";
import {
	clearPendingTeamInviteForEmail,
	createE2eApp,
	login,
	markSeedUserEmailVerified,
	mutationHeaders,
	parseSuccessEnvelope,
	resetSeedClaimToPending,
	uniqueClientIp,
} from "./e2e-helpers";

const DATABASE_URL: string = getApiConfig().database.url;

describe("Access hardening (e2e)", () => {
	let app: NestFastifyApplication;
	let mlkApiKeyId: string;

	beforeAll(async () => {
		app = await createE2eApp();

		const pool = new Pool({ connectionString: DATABASE_URL });
		await markSeedUserEmailVerified(pool, DEMO_CUSTOMERS.alice.email);
		await clearPendingTeamInviteForEmail(pool, TENANT_SEED_IDS.klTenant, PLATFORM_ACCOUNTS.customer.email);
		await resetSeedClaimToPending(pool, REWARD_SEED_IDS.claimPendingKl);
		const result = await pool.query<{ id: string }>(`SELECT id FROM public."TenantApiKey" WHERE "tenantId" = $1 LIMIT 1`, [TENANT_SEED_IDS.mlkTenant]);
		await pool.end();
		const keyId = result.rows[LIST_SLOT_INDEX.first]?.id;
		if (keyId === undefined) {
			throw new Error("Seed data missing MLK tenant API key — run pnpm db:seed");
		}
		mlkApiKeyId = keyId;
	});

	afterAll(async () => {
		await app.close();
	});

	it("rejects admin login for a normal user", async () => {
		const response = await app.inject({
			method: "POST",
			url: `${API_VERSION_PREFIX}/auth/login`,
			headers: mutationHeaders({
				"x-forwarded-for": uniqueClientIp(),
				"x-client-type": "admin",
			}),
			payload: { email: PLATFORM_ACCOUNTS.customer.email, password: PLATFORM_ACCOUNTS.customer.password },
		});

		expect([401, 403]).toContain(response.statusCode);
		if (response.statusCode === 401) {
			expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe("INVALID_CREDENTIALS");
		}
	});

	it("denies a normal user from calling admin RBAC APIs", async () => {
		const session = await login(app, PLATFORM_ACCOUNTS.customer.email, PLATFORM_ACCOUNTS.customer.password);

		const response = await app.inject({
			method: "GET",
			url: `${API_VERSION_PREFIX}/admin/roles`,
			headers: {
				cookie: `accessToken=${session.accessToken}; refreshToken=${session.refreshToken}`,
			},
		});

		expect(response.statusCode).toBe(403);
	});

	it("prevents user B from issuing codes for user A's claim", async () => {
		const bob = await login(app, DEMO_CUSTOMERS.bob.email, DEMO_CUSTOMERS.bob.password);

		const response = await app.inject({
			method: "POST",
			url: `${API_VERSION_PREFIX}/claims/${REWARD_SEED_IDS.claimPendingKl}/qr`,
			headers: mutationHeaders({
				cookie: `accessToken=${bob.accessToken}; refreshToken=${bob.refreshToken}`,
			}),
		});

		expect([403, 404]).toContain(response.statusCode);
	});

	it("allows the claim owner to issue fresh QR codes", async () => {
		const alice = await login(app, DEMO_CUSTOMERS.alice.email, DEMO_CUSTOMERS.alice.password);

		const response = await app.inject({
			method: "POST",
			url: `${API_VERSION_PREFIX}/claims/${REWARD_SEED_IDS.claimPendingKl}/qr`,
			headers: mutationHeaders({
				cookie: `accessToken=${alice.accessToken}; refreshToken=${alice.refreshToken}`,
			}),
		});

		expect(response.statusCode).toBe(201);
		expect(parseSuccessEnvelope(response, RewardClaimQrResponseSchema).success).toBe(true);
	});

	it("prevents a merchant owner from updating another org reward", async () => {
		const klOwner = await login(app, MERCHANT_ACCOUNTS.klOwner.email, MERCHANT_ACCOUNTS.klOwner.password, "merchant");

		const response = await app.inject({
			method: "PATCH",
			url: `${API_VERSION_PREFIX}/tenants/${TENANT_SEED_SLUGS.mlk}/rewards/${REWARD_SEED_IDS.mlkRewardDisabled}`,
			headers: mutationHeaders({
				cookie: `merchantAccessToken=${klOwner.accessToken}; merchantRefreshToken=${klOwner.refreshToken}`,
				"x-client-type": "merchant",
			}),
			payload: { title: "Cross-org takeover attempt" },
		});

		expect([403, 404]).toContain(response.statusCode);
	});

	it("prevents a merchant owner from revoking another org API key", async () => {
		const klOwner = await login(app, MERCHANT_ACCOUNTS.klOwner.email, MERCHANT_ACCOUNTS.klOwner.password, "merchant");

		const response = await app.inject({
			method: "POST",
			url: `${API_VERSION_PREFIX}/tenants/${TENANT_SEED_SLUGS.mlk}/api-keys/${mlkApiKeyId}/revoke`,
			headers: mutationHeaders({
				cookie: `merchantAccessToken=${klOwner.accessToken}; merchantRefreshToken=${klOwner.refreshToken}`,
				"x-client-type": "merchant",
			}),
		});

		expect([403, 404]).toContain(response.statusCode);
	});

	it("does not change credentials when adding an existing user as a tenant member", async () => {
		const klOwner = await login(app, MERCHANT_ACCOUNTS.klOwner.email, MERCHANT_ACCOUNTS.klOwner.password, "merchant");

		const createResponse = await app.inject({
			method: "POST",
			url: `${API_VERSION_PREFIX}/tenants/${TENANT_SEED_SLUGS.kl}/members/invite`,
			headers: mutationHeaders({
				cookie: `merchantAccessToken=${klOwner.accessToken}; merchantRefreshToken=${klOwner.refreshToken}`,
				"x-client-type": "merchant",
			}),
			payload: {
				email: PLATFORM_ACCOUNTS.customer.email,
				role: "CASHIER",
			},
		});

		expect(createResponse.statusCode).toBe(201);

		const victimSession = await login(app, PLATFORM_ACCOUNTS.customer.email, PLATFORM_ACCOUNTS.customer.password);
		expect(victimSession.accessToken.length).toBeGreaterThan(0);
	});
});
