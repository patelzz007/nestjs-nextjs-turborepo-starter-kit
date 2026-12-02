import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { callHandler, describeRoutes, mountWithRecorder, sent, type MessageClass, type Mounted } from "../../../../../../e2e/support/controller-harness";
import { RecordingReply } from "../../../../../../e2e/support/fake-reply";
import { AcceptLegalTermsCommand } from "../../../application/commands/accept-legal-terms/accept-legal-terms.command";
import { ApproveRewardCommand } from "../../../application/commands/approve-reward/approve-reward.command";
import { CreateRewardCommand } from "../../../application/commands/create-reward/create-reward.command";
import { RejectRewardCommand } from "../../../application/commands/reject-reward/reject-reward.command";
import { ReviseRewardCommand } from "../../../application/commands/revise-reward/revise-reward.command";
import { SetRewardMinimumTierCommand } from "../../../application/commands/set-reward-minimum-tier/set-reward-minimum-tier.command";
import { SubmitRewardForReviewCommand } from "../../../application/commands/submit-reward-for-review/submit-reward-for-review.command";
import { GetRewardAudienceQuery } from "../../../application/queries/get-reward-audience/get-reward-audience.query";
import { GetTenantRewardQuery } from "../../../application/queries/get-tenant-reward/get-tenant-reward.query";
import { ListMarketplaceRewardsQuery } from "../../../application/queries/list-marketplace-rewards/list-marketplace-rewards.query";
import { ListRewardCustomersQuery } from "../../../application/queries/list-reward-customers/list-reward-customers.query";
import { ListTenantRewardsQuery } from "../../../application/queries/list-tenant-rewards/list-tenant-rewards.query";
import { SummarizeTenantRewardsQuery } from "../../../application/queries/summarize-tenant-rewards/summarize-tenant-rewards.query";
import { RewardsAdminRewardsController } from "../admin-rewards.controller";
import { ConsumerRewardsController } from "../consumer-rewards.controller";
import { IntegrationRewardsController } from "../integration-rewards.controller";
import { RewardLegalController } from "../reward-legal.controller";
import { TenantRewardsController } from "../tenant-rewards.controller";
import { MARKETPLACE_PUBLIC_CACHE_CONTROL, MARKETPLACE_VIEWER_CACHE_CONTROL } from "../viewer-cache-control";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const ANONYMOUS = { kind: "anonymous", tenantId: null };
const MERCHANT = { tenantId: "org-1" };
const SLUG = { tenantSlug: "brew-and-bean" };
const QUERY = { page: 1 };
const REWARD_ID = "0199d0c0-0000-7000-8000-0000000000a1";
const REWARD = { rewardId: REWARD_ID };
const BODY = { title: "Free flat white" };

/** `execute` on the command or query bus with `type` built from the route's actor and `input`. */
function executes(type: MessageClass, input: object): readonly object[] {
	return [sent(type, { actor: ACTOR, input })];
}

describeRoutes(RewardsAdminRewardsController, "controller", [
	{ handler: "listPendingRewards", args: [ACTOR, QUERY], calls: "listPendingReview", with: [ACTOR, QUERY] },
	{ handler: "getReward", args: [ACTOR, REWARD], calls: "getForReview", with: [ACTOR, REWARD] },
	{ handler: "approveReward", args: [ACTOR, REWARD], calls: "execute", with: executes(ApproveRewardCommand, REWARD) },
	{ handler: "getRewardImageDownload", args: [ACTOR, { ...REWARD, imageId: "image-1" }], calls: "downloadUrl", with: [ACTOR, { ...REWARD, imageId: "image-1" }] },
	{ handler: "rejectReward", args: [ACTOR, REWARD, { reason: "Blurry photo" }], calls: "execute", with: executes(RejectRewardCommand, { ...REWARD, reason: "Blurry photo" }) },
]);

describe("RewardsAdminRewardsController.downloadRewardImagesArchive", () => {
	let mounted: Mounted<RewardsAdminRewardsController>;

	beforeAll(async () => {
		mounted = await mountWithRecorder(RewardsAdminRewardsController, "controller");
	});

	afterAll(async () => {
		await mounted.close();
	});

	it("sends the reward's images as an uncached, unsniffable attachment, with the file name encoded for any browser", async () => {
		const body = Buffer.from("zip");
		const reply = new RecordingReply();
		mounted.recorder.reset();
		mounted.recorder.answer("archive", { contentType: "application/zip", fileName: "café rewards.zip", body });

		await callHandler(mounted.instance, "downloadRewardImagesArchive", [ACTOR, REWARD, reply]);

		expect(mounted.recorder.calls).toEqual([{ method: "archive", args: [ACTOR, REWARD] }]);
		expect(Object.fromEntries(reply.headers)).toEqual({
			"Content-Type": "application/zip",
			"Content-Disposition": `attachment; filename="café rewards.zip"; filename*=UTF-8''caf%C3%A9%20rewards.zip`,
			"Cache-Control": "private, no-store, max-age=0",
			Pragma: "no-cache",
			"X-Content-Type-Options": "nosniff",
		});
		expect(reply.sentBody).toBe(body);
	});
});

describeRoutes(ConsumerRewardsController, "controller", [
	{ handler: "listRewards", args: [ANONYMOUS, QUERY, new RecordingReply()], calls: "execute", with: [sent(ListMarketplaceRewardsQuery, { actor: ANONYMOUS, input: QUERY })] },
	{ handler: "getReward", args: [ACTOR, REWARD, new RecordingReply()], calls: "getPublished", with: [ACTOR, REWARD] },
]);

describe("ConsumerRewardsController caching", () => {
	it.each([
		["a signed-out visitor: shared caches may keep it", ANONYMOUS, MARKETPLACE_PUBLIC_CACHE_CONTROL],
		["a signed-in viewer: never cached", ACTOR, MARKETPLACE_VIEWER_CACHE_CONTROL],
	])("marks the marketplace for %s", async (_case, actor: object, cacheControl: string) => {
		const mounted = await mountWithRecorder(ConsumerRewardsController, "controller");
		const listed = new RecordingReply();
		const detailed = new RecordingReply();

		await callHandler(mounted.instance, "listRewards", [actor, QUERY, listed]);
		await callHandler(mounted.instance, "getReward", [actor, REWARD, detailed]);

		expect([listed.headers.get("Cache-Control"), detailed.headers.get("Cache-Control")]).toEqual([cacheControl, cacheControl]);
		await mounted.close();
	});
});

describeRoutes(IntegrationRewardsController, "controller", [
	{ handler: "listRewards", args: [MERCHANT, ACTOR, QUERY], calls: "execute", with: executes(ListTenantRewardsQuery, { ...QUERY, ...MERCHANT }) },
	{ handler: "summarizeRewards", args: [MERCHANT, ACTOR, { days: 30 }], calls: "execute", with: executes(SummarizeTenantRewardsQuery, { days: 30, ...MERCHANT }) },
	{ handler: "getReward", args: [MERCHANT, ACTOR, REWARD], calls: "execute", with: executes(GetTenantRewardQuery, { ...MERCHANT, ...REWARD }) },
	{ handler: "createReward", args: [MERCHANT, ACTOR, BODY], calls: "execute", with: executes(CreateRewardCommand, { ...BODY, ...MERCHANT }) },
	{ handler: "updateReward", args: [MERCHANT, ACTOR, REWARD, BODY], calls: "execute", with: executes(ReviseRewardCommand, { ...BODY, ...MERCHANT, ...REWARD }) },
	{ handler: "publishReward", args: [MERCHANT, ACTOR, REWARD], calls: "execute", with: executes(SubmitRewardForReviewCommand, { ...MERCHANT, ...REWARD }) },
]);

describeRoutes(RewardLegalController, "controller", [
	{ handler: "getStatus", args: [ACTOR], calls: "checkoutStatus", with: [ACTOR] },
	{ handler: "acceptLegal", args: [ACTOR, { termsVersion: "2026-01" }], calls: "execute", with: executes(AcceptLegalTermsCommand, { termsVersion: "2026-01" }) },
]);

const SLUG_REWARD = { ...SLUG, ...REWARD };

describeRoutes(TenantRewardsController, "controller", [
	{ handler: "listRewards", args: [MERCHANT, ACTOR, SLUG, QUERY], calls: "execute", with: executes(ListTenantRewardsQuery, { ...QUERY, ...MERCHANT }) },
	{ handler: "summarizeRewards", args: [MERCHANT, ACTOR, SLUG, { days: 30 }], calls: "execute", with: executes(SummarizeTenantRewardsQuery, { days: 30, ...MERCHANT }) },
	{ handler: "listCustomers", args: [MERCHANT, ACTOR, SLUG, QUERY], calls: "execute", with: executes(ListRewardCustomersQuery, { ...QUERY, ...MERCHANT }) },
	{ handler: "getAudience", args: [MERCHANT, ACTOR, SLUG_REWARD], calls: "execute", with: executes(GetRewardAudienceQuery, { ...MERCHANT, ...REWARD }) },
	{ handler: "getReward", args: [MERCHANT, ACTOR, SLUG_REWARD], calls: "execute", with: executes(GetTenantRewardQuery, { ...MERCHANT, ...REWARD }) },
	{ handler: "createReward", args: [MERCHANT, ACTOR, SLUG, BODY], calls: "execute", with: executes(CreateRewardCommand, { ...BODY, ...MERCHANT }) },
	{ handler: "updateReward", args: [MERCHANT, ACTOR, SLUG_REWARD, BODY], calls: "execute", with: executes(ReviseRewardCommand, { ...BODY, ...MERCHANT, ...REWARD }) },
	{ handler: "publishReward", args: [MERCHANT, ACTOR, SLUG_REWARD], calls: "execute", with: executes(SubmitRewardForReviewCommand, { ...MERCHANT, ...REWARD }) },
	{
		handler: "setMinimumTier",
		args: [MERCHANT, ACTOR, SLUG_REWARD, { minimumTier: "GOLD" }],
		calls: "execute",
		with: executes(SetRewardMinimumTierCommand, { ...MERCHANT, ...REWARD, minimumTier: "GOLD" }),
	},
]);
