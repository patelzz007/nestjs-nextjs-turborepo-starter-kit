import { randomUUID } from "node:crypto";
import { PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";

import { type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API_VERSION_PREFIX, ApiErrorResponseSchema, RewardResponseSchema } from "@workspace/shared";

import { REWARD_SEED_IDS } from "../prisma/seed/rewards";
import { rewardImageSeedId } from "../prisma/seed/reward-images";
import { getApiConfig } from "../src/config/api-config";
import { createE2eApp, login, type LoginResult, parseSuccessEnvelope, resetSeedRewardToPendingReview } from "./e2e-helpers";

const DATABASE_URL: string = getApiConfig().database.url;

function rewardPath(rewardId: string): string {
	return `${API_VERSION_PREFIX}/admin/rewards/${rewardId}`;
}

function cookieOf(session: LoginResult): string {
	return `accessToken=${session.accessToken}; refreshToken=${session.refreshToken}`;
}

/**
 * Reviewers open one reward from the moderation queue: the route returns it in
 * full, whatever its status — and only to someone who may moderate rewards.
 */
describe("Admin reward detail (e2e)", () => {
	let app: NestFastifyApplication;
	let superAdmin: LoginResult;
	let consumer: LoginResult;

	beforeAll(async () => {
		app = await createE2eApp();
		// The seed's pending reward auto-publishes a day after seeding; this spec reads it in review.
		const pool = new Pool({ connectionString: DATABASE_URL });
		try {
			await resetSeedRewardToPendingReview(pool, REWARD_SEED_IDS.klRewardPending);
		} finally {
			await pool.end();
		}
		superAdmin = await login(app, PLATFORM_ACCOUNTS.superAdmin.email, PLATFORM_ACCOUNTS.superAdmin.password);
		consumer = await login(app, PLATFORM_ACCOUNTS.customer.email, PLATFORM_ACCOUNTS.customer.password);
	});

	afterAll(async () => {
		await app.close();
	});

	it("returns a pending reward in full, with its merchant and photos in display order", async () => {
		const response = await app.inject({ method: "GET", url: rewardPath(REWARD_SEED_IDS.klRewardPending), headers: { cookie: cookieOf(superAdmin) } });

		expect(response.statusCode).toBe(200);
		const { data } = parseSuccessEnvelope(response, RewardResponseSchema);
		expect(data).toMatchObject({ id: REWARD_SEED_IDS.klRewardPending, title: "20% off weekend brunch", status: "PENDING_REVIEW", category: "cafe" });
		expect(data.tenantName).toBeDefined();
		expect(data.images.map((image) => image.fileId)).toEqual(["01", "02", "03"].map((position) => rewardImageSeedId(`weekend-brunch/${position}.webp`)));
	});

	it("returns a reward that is no longer pending, so the page survives a decision", async () => {
		const response = await app.inject({ method: "GET", url: rewardPath(REWARD_SEED_IDS.klRewardPublished), headers: { cookie: cookieOf(superAdmin) } });

		expect(response.statusCode).toBe(200);
		expect(parseSuccessEnvelope(response, RewardResponseSchema).data.status).toBe("PUBLISHED");
	});

	it("does not shadow the moderation queue's own route", async () => {
		const response = await app.inject({ method: "GET", url: `${API_VERSION_PREFIX}/admin/rewards/pending`, headers: { cookie: cookieOf(superAdmin) } });

		expect(response.statusCode).toBe(200);
	});

	it("is a 404 for a reward that does not exist", async () => {
		const response = await app.inject({ method: "GET", url: rewardPath(randomUUID()), headers: { cookie: cookieOf(superAdmin) } });

		expect(response.statusCode).toBe(404);
		expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe("REWARD_NOT_FOUND");
	});

	it("is a 400 for an id that is not a uuid", async () => {
		const response = await app.inject({ method: "GET", url: rewardPath("not-a-uuid"), headers: { cookie: cookieOf(superAdmin) } });

		expect(response.statusCode).toBe(400);
	});

	it("is refused to someone who may not moderate rewards", async () => {
		const response = await app.inject({ method: "GET", url: rewardPath(REWARD_SEED_IDS.klRewardPending), headers: { cookie: cookieOf(consumer) } });

		expect(response.statusCode).toBe(403);
	});
});
