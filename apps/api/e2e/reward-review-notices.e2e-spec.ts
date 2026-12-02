import { randomUUID } from "node:crypto";

import { CommandBus } from "@nestjs/cqrs";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { TENANT_SEED_IDS } from "../prisma/seed/tenants";
import { rewardCoverImageSeedId } from "../prisma/seed/reward-images";
import { getApiConfig } from "../src/config/api-config";
import { ApproveRewardCommand } from "../src/contexts/rewards/application/commands/approve-reward/approve-reward.command";
import { RejectRewardCommand } from "../src/contexts/rewards/application/commands/reject-reward/reject-reward.command";
import { FanOutNotificationCommand } from "../src/contexts/notifications/application/commands/fan-out-notification/fan-out-notification.command";
import { NOTIFICATIONS_FAN_OUT_OPERATION } from "../src/contexts/notifications/application/services/notification-dispatcher";
import { ActorContextSchema, systemActor, type ActorContext } from "../src/platform/application/actor-context";
import { deleteNotificationsByPayload, notificationsByPayload, type NotificationRow } from "./support/notification-rows";
import { createE2eApp, withTenantMember } from "./e2e-helpers";

const DAY_MS = 86_400_000;

const IdRowSchema = z.object({ id: z.string() });

/** The fan-out job's own actor (as the notification queue's processor runs it). */
const FAN_OUT_ACTOR: ActorContext = systemActor(NOTIFICATIONS_FAN_OUT_OPERATION, "job", null, "Fan out one notification (e2e)", null);

/**
 * A moderation decision tells the tenant's owners in the decision's own transaction: claims'
 * in-transaction handler writes one reward-inbox notice per active owner (mechanism 1).
 */
describe("Reward review notices (e2e)", () => {
	let app: NestFastifyApplication;
	let pool: Pool;
	let reviewer: ActorContext;
	let ownerId: string;
	let ownerIds: string[];
	const rewardIds: string[] = [];

	async function pendingReward(): Promise<string> {
		const id = randomUUID();
		await withTenantMember(app, ownerId, TENANT_SEED_IDS.klTenant, (tx) =>
			tx.reward.create({
				data: {
					id,
					tenantId: TENANT_SEED_IDS.klTenant,
					title: `E2E review ${id}`,
					description: "Created by reward-review-notices.e2e-spec.ts",
					rewardType: "FREE_ITEM",
					freeItemName: "Coffee (12 oz)",
					freeItemSku: "E2E-COFFEE-12OZ",
					category: "cafe",
					images: { create: [{ fileId: rewardCoverImageSeedId("free-coffee"), position: 0 }] },
					quantityTotal: 5,
					quantityRemaining: 5,
					expiryDate: Date.now() + 30 * DAY_MS,
					status: "PENDING_REVIEW",
					submittedForReviewAt: Date.now(),
					autoPublishAt: Date.now() + DAY_MS,
					referralsEnabled: false,
				},
			}),
		);
		rewardIds.push(id);
		return id;
	}

	async function noticesFor(rewardId: string): Promise<NotificationRow[]> {
		return notificationsByPayload(pool, "rewardId", [rewardId]);
	}

	beforeAll(async () => {
		app = await createE2eApp();
		pool = new Pool({ connectionString: getApiConfig().database.url });
		ownerId = IdRowSchema.parse((await pool.query(`SELECT id FROM public."User" WHERE email = 'brew.owner@kl-rewards.demo'`)).rows.at(0)).id;
		const superAdminId = IdRowSchema.parse((await pool.query(`SELECT id FROM public."User" WHERE email = 'superadmin@example.com'`)).rows.at(0)).id;
		reviewer = ActorContextSchema.parse({
			kind: "user",
			userId: superAdminId,
			sessionId: randomUUID(),
			tenantId: null,
			isSuperAdmin: true,
			accessScope: "tenant",
			impersonatorUserId: null,
			request: { requestId: randomUUID(), ip: null, userAgent: null, deviceLabel: null, endpoint: null },
		});
		const owners = await pool.query(
			`SELECT "userId" AS id FROM public."Membership" WHERE "tenantId" = $1 AND role = 'OWNER' AND status = 'ACTIVE' AND "isDeleted" = false ORDER BY "userId"`,
			[TENANT_SEED_IDS.klTenant],
		);
		ownerIds = z
			.array(IdRowSchema)
			.parse(owners.rows)
			.map((row) => row.id);
		expect(ownerIds.length).toBeGreaterThan(0);
	});

	afterAll(async () => {
		// Fixture teardown through the superuser pool: this spec's rewards and their notices.
		await deleteNotificationsByPayload(pool, "rewardId", rewardIds);
		await pool.query(`DELETE FROM public."RewardImage" WHERE "rewardId" = ANY($1)`, [rewardIds]);
		await pool.query(`DELETE FROM public."Reward" WHERE id = ANY($1)`, [rewardIds]);
		await pool.end();
		await app.close();
	});

	it("tells every active owner that the reward went live when it is approved", async () => {
		const rewardId = await pendingReward();

		await app.get(CommandBus).execute(new ApproveRewardCommand(reviewer, { rewardId }));

		const notices = await noticesFor(rewardId);
		expect(notices.map((notice) => notice.recipientUserId)).toEqual(ownerIds);
		expect(notices.every((notice) => notice.typeKey === "rewards.reward-approved")).toBe(true);
	});

	it("emails an owner who has no merchant app instead of pushing to nobody (the push's fallback)", async () => {
		const rewardId = await pendingReward();
		await app.get(CommandBus).execute(new ApproveRewardCommand(reviewer, { rewardId }));
		const notificationIds = z
			.array(IdRowSchema)
			.parse((await pool.query(`SELECT id FROM public."Notification" WHERE payload->>'rewardId' = $1`, [rewardId])).rows)
			.map((row) => row.id);

		for (const notificationId of notificationIds) {
			await app.get(CommandBus).execute(new FanOutNotificationCommand(FAN_OUT_ACTOR, { notificationId }));
		}

		const withMerchantApp = new Set(
			z
				.array(z.object({ userId: z.string() }))
				.parse(
					(await pool.query(`SELECT DISTINCT "userId" FROM public."PushDevice" WHERE "userId" = ANY($1) AND surface = 'MERCHANT' AND "revokedAt" IS NULL`, [ownerIds])).rows,
				)
				.map((row) => row.userId),
		);
		const deliveries = z
			.array(z.object({ recipientUserId: z.string(), channel: z.string(), status: z.string(), reason: z.string().nullable() }))
			.parse(
				(
					await pool.query(
						`SELECT "recipientUserId", channel, status, reason FROM public."NotificationDelivery" WHERE "notificationId" = ANY($1) ORDER BY "recipientUserId", channel`,
						[notificationIds],
					)
				).rows,
			);
		const withoutApp = ownerIds.filter((id) => !withMerchantApp.has(id));
		expect(withoutApp.length).toBeGreaterThan(0);
		for (const owner of withoutApp) {
			const channels = deliveries.filter((row) => row.recipientUserId === owner).map((row) => `${row.channel}:${row.reason ?? "-"}`);
			expect(channels).toContain("PUSH:no-device");
			expect(channels.some((entry) => entry.startsWith("EMAIL:"))).toBe(true);
		}
	});

	it("tells the owners why when it is rejected", async () => {
		const rewardId = await pendingReward();

		await app.get(CommandBus).execute(new RejectRewardCommand(reviewer, { rewardId, reason: "The photo shows another shop's product." }));

		const notices = await noticesFor(rewardId);
		expect(notices.map((notice) => [notice.recipientUserId, notice.typeKey, notice.payload.reason])).toEqual(
			ownerIds.map((id) => [id, "rewards.reward-rejected", "The photo shows another shop's product."]),
		);
	});
});
