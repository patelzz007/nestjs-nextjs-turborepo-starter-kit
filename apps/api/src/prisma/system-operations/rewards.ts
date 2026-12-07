import { runtime, tables, type SystemOperationGroup } from "./definition";

/**
 * The reward contexts' RLS-bypassing operations: rewards and their marketplace and review, claims, referrals, POS
 * pairing, tiers, reporting (A-11).
 */
export const REWARDS_SYSTEM_OPERATIONS = {
	"queue.rewards.auto_publish": runtime(
		"BullMQ worker: publish scheduled rewards, and tell each tenant's owners (its slug and owners read in the same transaction)",
		tables("Reward", "RewardImage", "RewardLocationScope", "Location", "RewardAuditLog", "RewardNotification", "OutboxEvent", "Tenant", "Membership"),
	),
	"queue.claims.expire_pending": runtime(
		"BullMQ worker: expire pending reward claims",
		tables("RewardClaim", "Reward", "RewardImage", "RewardLocationScope", "Location", "RewardAuditLog", "OutboxEvent"),
	),
	"queue.claims.expire_holds": runtime(
		"BullMQ worker: give overdue claim holds' units back",
		tables("RewardClaimHold", "Reward", "RewardImage", "RewardLocationScope", "Location", "RewardAuditLog"),
	),
	"queue.claims.expire_referrer": runtime(
		"BullMQ worker: expire referrer reward claims",
		tables("RewardClaim", "Reward", "RewardImage", "RewardLocationScope", "Location", "RewardAuditLog", "OutboxEvent"),
	),
	"claims.otp.request": runtime(
		"Read a claimable reward (and whether it was given to the customer) and the customer, store the claim code, and request the code email",
		tables(
			"Reward",
			"RewardImage",
			"RewardLocationScope",
			"RewardAudienceMember",
			"Location",
			"User",
			"RewardOtpChallenge",
			"RewardClaimHold",
			"RewardClaim",
			"Tenant",
			"TenantCustomerBan",
			"EmailLog",
			"OutboxEvent",
		),
	),
	"claims.reward.claim": runtime(
		"Lock the customer, spend the claim code, check the merchant operates and has not banned the customer and that the reward is for them, reserve one unit, attach a referral, store the claim with the verified phone, and link the customer to the tenant (ADR 073)",
		tables(
			"RewardLegalAcceptance",
			"User",
			"RewardOtpChallenge",
			"RewardClaimHold",
			"Reward",
			"RewardImage",
			"RewardLocationScope",
			"RewardAudienceMember",
			"Location",
			"RewardReferral",
			"RewardClaim",
			"Tenant",
			"TenantCustomerBan",
			"TenantCustomer",
		),
	),
	"rewards.referral_credit.deliver": runtime(
		"Read a credited referral's referrer email and mark it notified — whoever triggered the delivery (the POS checkout right after commit, or the retry job)",
		tables("RewardReferral", "RewardClaim", "Reward", "RewardLocationScope", "Location", "User", "EmailLog", "OutboxEvent"),
	),
	"marketplace.published_rewards.read": runtime(
		"Read published consumer rewards for the public marketplace, including their images, stores, the merchant named by a city filter, and whether a reward for chosen customers was given to the viewer",
		tables("Reward", "RewardImage", "StoredFile", "FileVariant", "RewardLocationScope", "RewardAudienceMember", "Location", "Tenant", "TenantMerchantProfile"),
	),
	"rewards.customers.read": runtime(
		"A merchant reads its customers (name and masked email) to give a reward to chosen ones, and who a reward was given to",
		tables("TenantCustomer", "User", "Reward", "RewardAudienceMember", "RewardImage", "RewardLocationScope", "Location"),
	),
	"rewards.admin_review": runtime(
		"Review a consumer reward across tenants: the moderation queue, the decision, its audit row, the owners' notice (the tenant's slug and owners, read in the decision's transaction) and the image download",
		tables(
			"Reward",
			"RewardImage",
			"StoredFile",
			"FileVariant",
			"RewardLocationScope",
			"Location",
			"RewardAuditLog",
			"RewardNotification",
			"OutboxEvent",
			"Tenant",
			"Membership",
		),
	),
	"rewards.sales.merchant_summary": runtime(
		"Read merchant names/categories for sales breakdowns (customer spending, admin top merchants) — ids come from sales the caller may already see",
		tables("Tenant", "TenantMerchantProfile"),
	),
	"reporting.platform_analytics.read": runtime(
		"Read platform-wide sales and reward analytics for an admin",
		tables("RewardSale", "RewardRedemption", "RewardClaim", "Reward", "RewardLocationScope", "Location", "Tenant", "TenantMerchantProfile", "RewardReferral"),
	),
	"referrals.reward_link.create": runtime(
		"Lock the signed-in referrer, check the reward can be shared, count their unused links and insert one PENDING reward referral",
		tables("User", "Reward", "RewardReferral"),
	),
	"referrals.attribution.record": runtime(
		"Read a PENDING reward referral by the link's token and store it as the signed-in referee's pending attribution",
		tables("RewardReferral", "User"),
	),
	"pos.terminal.pair": runtime(
		"POST /integration/terminals/pair: the till has no credential yet — find the terminal by its one-time code, mint its POS key, bind it (the code is the only authorization)",
		tables("TenantTerminal", "Tenant", "TenantMerchantProfile", "TenantApiKey", "RewardAuditLog", "Location"),
	),
	"tiers.standing.read": runtime(
		"Customer tiers (ADR 085): read customers' tier standings and history, the tier rules, and the counted redemptions behind them (each merchant's name, the staff memberships that leave a redemption out) — for the customer's own tier page, a merchant's view of its customers' tiers (after the merchant-access check) and platform staff's",
		tables("CustomerTierStanding", "CustomerTierChange", "CustomerTierSettings", "RewardRedemption", "Membership", "Tenant", "TenantCustomer", "User"),
	),
	"tiers.standing.evaluate": runtime(
		"Customer tiers (ADR 085): re-evaluate customers' tiers from their counted redemptions — just after a redemption and in the nightly review — and record each promotion, demotion warning and demotion with its notification",
		tables("CustomerTierStanding", "CustomerTierChange", "CustomerTierSettings", "RewardRedemption", "Membership", "Notification"),
	),
	"tiers.settings.write": runtime("Platform staff with SYSTEM_SETTINGS:UPDATE: change the tier rules, with a reason (ADR 085)", tables("CustomerTierSettings", "User")),
} satisfies SystemOperationGroup;
