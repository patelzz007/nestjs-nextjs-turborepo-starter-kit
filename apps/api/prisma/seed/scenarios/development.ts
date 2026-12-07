import type { User } from "@prisma/client";
import { DEMO_CUSTOMERS, MERCHANT_ACCOUNTS, PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";

import { seedAccountSecurity, type AccountSecurityCastEmails } from "../account-security";
import { seedAuthorizationKernel } from "../authorization-kernel";
import { prisma } from "../client";
import { ACTIVE_EXTRA_SEED_USER_EMAILS, EXTRA_SEED_USER_EMAILS, generateAdditionalSeedData } from "../extra-users";
import { useSeedRandom } from "../helpers";
import { seedAnalyticsHistory } from "../analytics-history";
import { seedCustomerBans } from "../customer-bans";
import { seedAccountErasures } from "../account-erasures";
import { seedSavedViews } from "../saved-views";
import { seedFeatureFlags } from "../feature-flags";
import { seedCustomerTiers } from "../customer-tiers";
import { printMerchantNetworkCredentials, seedMerchantNetwork } from "../merchant-network";
import { REWARDS_PER_LOCATION } from "../merchant-network-plan";
import { seedAuditRetention } from "../audit-retention";
import { seedPayments } from "../payments";
import { seedAttachmentNotices } from "../notification-attachments";
import { seedNotificationsDemo } from "../notifications-demo";
import { alignCustomerAccountAges } from "../customer-account-age";
import { seedFaker } from "../seed-faker";
import type { SeedRunOptions } from "../seed-options";
import { seedFileLifecycle } from "../files";
import { seedKanbanBoard } from "../kanban";
import { seedGeo } from "../geo-seed";
import { seedGeoDemo } from "../geo-demo";
import { seedKernelDecisionAudits } from "../kernel-decision-audit";
import { seedTenantReviewStates } from "../tenant-review-states";
import { seedHttpAuditTrail } from "../http-audit";
import { seedGithubAccountLinks } from "../github-account-links";
import { seedGithubWebhooks } from "../github-webhooks";
import { seedDocsPublishing } from "../docs-publishing";
import { seedWebhooks } from "../webhooks";
import { seedOwnProfileHistory } from "../own-profile";
import { seedAnalyticsIngest } from "../analytics-ingest";
import { seedPlatformRecords } from "../platform-records";
import { seedOperations } from "../operations";
import { seedEmailDelivery } from "../email-delivery";
import { seedInboxDeadLetters } from "../inbox-dead-letters";
import { TENANT_SEED_IDS, TENANT_SEED_SLUGS, printTenantSeedCredentials } from "../tenants";
import { seedProducts } from "../products";
import { seedReferenceData } from "../reference-data";
import { requireRow } from "../require-row";
import { cleanupRewardSeedData, printRewardSeedCredentials, REWARD_SEED_IDS, seedRewards } from "../rewards";
import { seedSamplePlatform } from "../sample-platform";
import { seedLocationRoles } from "../location-roles";
import { seedTenantAccess } from "../tenant-access";
import { createSocialIdentities, createSocialSignInAttempts } from "../social-sign-in";
import { createMagicLinkTokens, createPasswordResetTokens, createRefreshTokens } from "../tokens";
import { seedRbacDemo } from "../rbac-demo";
import { seedSignupReferralCodes, seedSignupReferralDemo } from "../signup-referrals";
import { assignAdditionalPermissions, assignRolesToUsers, createUsers } from "../users";
import { printPlatformAccountCredentials } from "./platform-accounts";
import { seedLog } from "../seed-log";

/** Demo accounts for the account-security history (none is used by the e2e suites' logins). */
const DEVELOPMENT_ACCOUNT_SECURITY_CAST: AccountSecurityCastEmails = {
	namespace: "seed.account-security",
	superAdmin: PLATFORM_ACCOUNTS.superAdmin.email,
	recoveredUser: DEMO_CUSTOMERS.bob.email,
	mfaUser: DEMO_CUSTOMERS.david.email,
	enrollingUser: DEMO_CUSTOMERS.henry.email,
	lockedUser: DEMO_CUSTOMERS.grace.email,
	supportAccess: { tenantId: TENANT_SEED_IDS.klTenant, ownerEmail: MERCHANT_ACCOUNTS.klOwner.email },
};

/** Seed accounts that never shop as customers (platform staff); every other seeded user may appear in the analytics history. */
const NON_CUSTOMER_SEED_EMAILS: readonly string[] = [PLATFORM_ACCOUNTS.superAdmin.email, PLATFORM_ACCOUNTS.admin.email, PLATFORM_ACCOUNTS.manager.email];

/**
 * The extra customers whose year is scripted for the customer tiers (analytics-history.ts `TierCast`): two active ones
 * (extra users 0–16 are active). A missing one fails the seed at `requireRow`.
 */
const TIER_CAST_EXTRA_USER_POSITION: { readonly lapsing: number; readonly lapsed: number; readonly lapsingGold: number } = { lapsing: 14, lapsed: 15, lapsingGold: 16 };
const TIER_CAST_LAPSING_EMAIL: string = EXTRA_SEED_USER_EMAILS.at(TIER_CAST_EXTRA_USER_POSITION.lapsing) ?? "";
const TIER_CAST_LAPSED_EMAIL: string = EXTRA_SEED_USER_EMAILS.at(TIER_CAST_EXTRA_USER_POSITION.lapsed) ?? "";
const TIER_CAST_LAPSING_GOLD_EMAIL: string = EXTRA_SEED_USER_EMAILS.at(TIER_CAST_EXTRA_USER_POSITION.lapsingGold) ?? "";
/** The merchant network's Diamond cast (merchant-network-plan.ts `NetworkTierCast`): two more active extra customers. */
const NETWORK_TIER_CAST_EXTRA_USER_POSITION: { readonly lapsingDiamond: number; readonly lapsedDiamond: number } = { lapsingDiamond: 17, lapsedDiamond: 18 };
const NETWORK_TIER_CAST_LAPSING_EMAIL: string = EXTRA_SEED_USER_EMAILS.at(NETWORK_TIER_CAST_EXTRA_USER_POSITION.lapsingDiamond) ?? "";
const NETWORK_TIER_CAST_LAPSED_EMAIL: string = EXTRA_SEED_USER_EMAILS.at(NETWORK_TIER_CAST_EXTRA_USER_POSITION.lapsedDiamond) ?? "";
/** Every customer whose year is scripted for the tiers: none of them appears in any random visit. */
const TIER_CAST_EMAILS: readonly string[] = [
	TIER_CAST_LAPSING_EMAIL,
	TIER_CAST_LAPSED_EMAIL,
	TIER_CAST_LAPSING_GOLD_EMAIL,
	NETWORK_TIER_CAST_LAPSING_EMAIL,
	NETWORK_TIER_CAST_LAPSED_EMAIL,
];

/**
 * The customers who return to five of the merchant network's merchants all year, and so reach Diamond (ADR 085):
 * the first five active extra customers (none of the tier cast).
 */
const LOYAL_CUSTOMER_COUNT = 5;
const LOYAL_CUSTOMER_EMAILS: readonly string[] = EXTRA_SEED_USER_EMAILS.slice(0, LOYAL_CUSTOMER_COUNT);

/**
 * The customers who visit the merchant network now and then: the other active extra customers. The named test
 * accounts (alice, bob, …) are left out, because the e2e suites pin their tiers. So are the tier cast, whose year is
 * scripted to the day.
 */
const NETWORK_VISITOR_EMAILS: readonly string[] = ACTIVE_EXTRA_SEED_USER_EMAILS.filter((email) => !LOYAL_CUSTOMER_EMAILS.includes(email) && !TIER_CAST_EMAILS.includes(email));

/**
 * `development` scenario (the default): reference data plus the full demo
 * dataset — test accounts, geo, categories, products,
 * the two demo tenants with rewards, and stores.
 *
 * Re-running converges: the two demo tenants are upserted and only THEIR
 * re-creatable rows are replaced (cleanupRewardSeedData). Other tenants
 * (including the `enterprise` scenario's) and every audit table are never
 * touched. Demo data is drawn from `@faker-js/faker`, seeded by `--seed` (deterministic).
 */
async function cleanVolatileSeedRows(primaryUsers: readonly User[]): Promise<void> {
	const extraUsers = await prisma.user.findMany({ where: { email: { in: [...EXTRA_SEED_USER_EMAILS] }, isDeleted: false }, select: { id: true } });
	const userId = { in: [...primaryUsers.map((user) => user.id), ...extraUsers.map((user) => user.id)] };
	await prisma.passwordResetToken.deleteMany({ where: { userId } });
	await prisma.magicLinkToken.deleteMany({ where: { userId } });
	await prisma.socialIdentity.deleteMany({ where: { userId } });
	// A sign-in attempt names no account; they live ten minutes, so clearing them with the seed's own loses nothing.
	await prisma.socialSignInAttempt.deleteMany({ where: { OR: [{ userId }, { userId: null }] } });
	await prisma.refreshToken.deleteMany({ where: { userId } });
}

export async function runDevelopmentScenario(options: SeedRunOptions): Promise<void> {
	useSeedRandom(options.seed);
	const { permissions, roles } = await seedReferenceData();

	seedLog("Creating users...");
	const users = await createUsers();

	// ── Idempotency cleanup ─────────────────────────────────────────────
	// Reference data (permissions, roles, users, tags, URLs) is upserted so it
	// survives re-runs. Rows with random/unique values (refresh tokens, clicks,
	// API keys, usage logs, reset tokens) have no stable key to upsert against —
	// delete them, but ONLY the seed accounts' rows (and the anonymous demo
	// URLs' clicks), so re-running converges without touching anyone else.
	seedLog("Cleaning volatile demo rows of the seed accounts...");
	await cleanVolatileSeedRows(users);
	seedLog("✅ Volatile demo rows cleaned\n");
	const userRole = requireRow(
		roles.find((r) => r.name === "User"),
		"role User",
	);
	const extraUsers = await generateAdditionalSeedData(roles, userRole);
	const allUsers = [...users, ...extraUsers];
	seedLog(`✅ ${String(allUsers.length)} users (${String(users.length)} primary + ${String(extraUsers.length)} additional)`);

	seedLog("Issuing signup referral codes...");
	await seedSignupReferralCodes(allUsers);
	await seedSignupReferralDemo(allUsers);

	seedLog("Assigning roles to users...");
	await assignRolesToUsers(users, roles);
	seedLog("✅ User roles assigned");

	seedLog("Assigning user-level permission overrides...");
	await assignAdditionalPermissions(users, permissions);
	seedLog("✅ Permission overrides assigned");

	seedLog("Seeding RBAC administration history (support roles, overrides, retired rows, audit trail)...");
	const rbacSummary = await seedRbacDemo(users, roles, permissions);
	seedLog(`✅ RBAC history: ${String(rbacSummary.roles)} roles, ${String(rbacSummary.auditRows)} permission audit rows`);

	seedLog("Seeding Authorization Kernel (ACLs, Policies)...");
	const kernelSummary = await seedAuthorizationKernel(users, roles);
	seedLog(`✅ Legacy resource ACLs: ${String(kernelSummary.acls)}`);

	seedLog("Creating refresh tokens...");
	await createRefreshTokens(allUsers);
	seedLog("✅ Refresh tokens created");

	seedLog("Creating password reset tokens...");
	await createPasswordResetTokens(users);
	const passwordResetCount = await prisma.passwordResetToken.count();
	seedLog(`✅ ${String(passwordResetCount)} password reset tokens`);

	seedLog("Creating magic links...");
	await createMagicLinkTokens(users);
	const magicLinkCount = await prisma.magicLinkToken.count();
	seedLog(`✅ ${String(magicLinkCount)} magic links`);

	seedLog("Creating social sign-in identities and attempts...");
	await createSocialIdentities(users);
	await createSocialSignInAttempts(users);
	const socialIdentityCount = await prisma.socialIdentity.count();
	const socialAttemptCount = await prisma.socialSignInAttempt.count();
	seedLog(`✅ ${String(socialIdentityCount)} linked identities, ${String(socialAttemptCount)} social sign-in attempts`);

	seedLog("Seeding geo data (regions, countries, states, cities)...");
	await seedGeo();

	seedLog("Seeding sample categories...");
	const sampleSummary = await seedSamplePlatform();
	seedLog(`✅ Categories: ${String(sampleSummary.categories)}`);

	seedLog("Seeding sample parked Kafka records (InboxDeadLetter)...");
	const deadLetterCount = await seedInboxDeadLetters();
	seedLog(`✅ ${String(deadLetterCount)} parked analytics-consumer records`);

	seedLog("Seeding sample email log + delivery webhook history...");
	const emailEventCount = await seedEmailDelivery();
	seedLog(`✅ ${String(emailEventCount)} email delivery events`);

	seedLog("Seeding demo products...");
	const productSummary = await seedProducts();
	seedLog(`✅ Products: ${String(productSummary.products)} items`);

	seedLog("Cleaning rewards platform seed data...");
	await cleanupRewardSeedData();
	seedLog("✅ Rewards seed cleanup done");

	const adminUser = requireRow(
		users.find((u) => u.email === PLATFORM_ACCOUNTS.admin.email),
		`user ${PLATFORM_ACCOUNTS.admin.email}`,
	);

	const superAdminUser = requireRow(
		users.find((u) => u.email === PLATFORM_ACCOUNTS.superAdmin.email),
		`user ${PLATFORM_ACCOUNTS.superAdmin.email}`,
	);

	seedLog("Seeding rewards platform (tenants, merchants, rewards, claims)...");
	const rewardSummary = await seedRewards(adminUser, allUsers);
	seedLog(
		`✅ Rewards: ${String(rewardSummary.tenants)} tenants, ${String(rewardSummary.rewards)} rewards, ${String(rewardSummary.claims)} claims, ${String(rewardSummary.redemptions)} redemptions`,
	);
	seedLog("Seeding a year of POS activity for the analytics dashboards and exports...");
	const history = await seedAnalyticsHistory({
		random: seedFaker(options.seed, "analytics-history"),
		nowMs: Date.now(),
		// The network's Diamond cast is scripted there to the day: a random bill here would move its tier dates.
		customerIds: allUsers
			.filter((user) => !NON_CUSTOMER_SEED_EMAILS.includes(user.email) && user.email !== NETWORK_TIER_CAST_LAPSING_EMAIL && user.email !== NETWORK_TIER_CAST_LAPSED_EMAIL)
			.map((user) => user.id),
		// Two of the extra customers live a scripted year, so the tiers show a pending warning and a demotion (ADR 085).
		tierCast: {
			lapsingUserId: requireRow(
				allUsers.find((user) => user.email === TIER_CAST_LAPSING_EMAIL),
				TIER_CAST_LAPSING_EMAIL,
			).id,
			lapsedUserId: requireRow(
				allUsers.find((user) => user.email === TIER_CAST_LAPSED_EMAIL),
				TIER_CAST_LAPSED_EMAIL,
			).id,
			lapsingGoldUserId: requireRow(
				allUsers.find((user) => user.email === TIER_CAST_LAPSING_GOLD_EMAIL),
				TIER_CAST_LAPSING_GOLD_EMAIL,
			).id,
		},
		createdByUserId: REWARD_SEED_IDS.mlkOwnerUser,
	});
	seedLog(`✅ Analytics history: ${String(history.rewards)} campaign rewards, ${String(history.claims)} claims, ${String(history.sales)} paid bills`);
	seedLog(`Seeding the merchant network (six more merchants, their branches, ${String(REWARDS_PER_LOCATION)} rewards a branch, loyal customers)...`);
	const network = await seedMerchantNetwork({
		random: seedFaker(options.seed, "merchant-network"),
		nowMs: Date.now(),
		customerIds: NETWORK_VISITOR_EMAILS.map(
			(email) =>
				requireRow(
					allUsers.find((user) => user.email === email),
					email,
				).id,
		),
		loyalCustomerIds: LOYAL_CUSTOMER_EMAILS.map(
			(email) =>
				requireRow(
					allUsers.find((user) => user.email === email),
					email,
				).id,
		),
		tierCast: {
			lapsingDiamondUserId: requireRow(
				allUsers.find((user) => user.email === NETWORK_TIER_CAST_LAPSING_EMAIL),
				NETWORK_TIER_CAST_LAPSING_EMAIL,
			).id,
			lapsedDiamondUserId: requireRow(
				allUsers.find((user) => user.email === NETWORK_TIER_CAST_LAPSED_EMAIL),
				NETWORK_TIER_CAST_LAPSED_EMAIL,
			).id,
		},
		adminUser,
		userRole,
	});
	seedLog(
		`✅ Merchant network: ${String(network.tenants)} merchants, ${String(network.locations)} branches, ${String(network.rewards)} rewards, ${String(network.claims)} claims, ${String(network.redemptions)} redemptions, ${String(network.loyalCustomers)} loyal customers`,
	);
	seedLog("Seeding merchant customer bans (one active, one lifted)...");
	const customerBans = await seedCustomerBans(Date.now());
	seedLog(`✅ ${String(customerBans)} customer bans`);
	seedLog("Seeding payments (Billplz, CHIP, HitPay and the fake gateway, every status)...");
	const payments = await seedPayments(Date.now());
	seedLog(`✅ ${String(payments.payments)} payments with ${String(payments.events)} events`);
	seedLog("Seeding audit retention (legal holds, the retention run log)...");
	const retention = await seedAuditRetention(Date.now());
	seedLog(`✅ ${String(retention.holds)} legal holds, ${String(retention.runs)} retention runs`);
	seedLog('Seeding account erasures (one in each state, and a "Deleted user" tombstone)...');
	const erasures = await seedAccountErasures(Date.now());
	seedLog(`✅ ${String(erasures.requests)} erasure requests`);
	seedLog("Seeding saved views on admin lists (own, shared, removed)...");
	seedLog(`✅ ${String(await seedSavedViews(Date.now()))} saved views`);
	seedLog("Seeding feature flag settings...");
	seedLog(`✅ ${String(await seedFeatureFlags(Date.now()))} feature flag settings`);
	seedLog("Seeding customer tiers (the rules; every customer's tier and history replayed from their redemptions)...");
	const tiers = await seedCustomerTiers(Date.now());
	seedLog(
		`✅ Tiers: ${String(tiers.customers)} customers (${String(tiers.byTier.BRONZE)} Bronze, ${String(tiers.byTier.SILVER)} Silver, ${String(tiers.byTier.GOLD)} Gold, ${String(tiers.byTier.DIAMOND)} Diamond — the merchant network's loyal customers),${String(tiers.changes)} tier changes, ${String(tiers.warnings)} pending warnings, ${String(tiers.lockedRewards)} rewards for a minimum tier`,
	);
	const alignedAccounts = await alignCustomerAccountAges(
		options.seed,
		allUsers.map((user) => user.id),
	);
	seedLog(`✅ ${String(alignedAccounts)} customer accounts dated before their first claim / bill`);
	seedLog("Seeding tenant review + lifecycle states (reviewed requests, rejected store, deletion flow, deleted user)...");
	const reviewStates = await seedTenantReviewStates(adminUser);
	seedLog(
		`✅ ${String(reviewStates.reviewedAccessRequests)} reviewed access requests, ${String(reviewStates.rejectedLocationRequests)} rejected store request, ${String(reviewStates.lifecycleTenants)} tenants in a lifecycle state (deletion, suspension, ban), ${String(reviewStates.deletedUsers)} soft-deleted user, ${String(reviewStates.bannedUsers)} banned user`,
	);
	seedLog("Seeding authorization kernel decision audit rows...");
	const kernelDecisions = await seedKernelDecisionAudits();
	seedLog(`✅ ${String(kernelDecisions)} kernel decision audit rows`);
	seedLog("Seeding tenant access (role copies, a 48-hour and a permanent grant, a reward share)...");
	const tenantAccess = await seedTenantAccess();
	seedLog(
		`✅ Tenant access: ${String(tenantAccess.tenantsProvisioned)} tenants with role copies, ${String(tenantAccess.grants)} grants, ${String(tenantAccess.shares)} shares`,
	);
	seedLog("Seeding location roles...");
	const locationRoles = await seedLocationRoles(roles);
	seedLog(`✅ Location roles: ${String(locationRoles.scopesWithRole)} location scopes with a role, ${String(locationRoles.closedLocations)} closed location`);

	seedLog("Seeding file lifecycle demo data (KYB evidence, product image, deleted uploads)...");
	const fileSummary = await seedFileLifecycle();
	seedLog(`✅ Files: ${String(fileSummary.files)} stored files (objects written through the ${fileSummary.provider} storage adapter)`);

	seedLog("Seeding the staff kanban board (columns, tasks, comments, attachments)...");
	const kanbanSummary = await seedKanbanBoard();
	seedLog(
		`✅ Kanban: ${String(kanbanSummary.columns)} columns, ${String(kanbanSummary.tasks)} tasks, ${String(kanbanSummary.comments)} comments, ${String(kanbanSummary.attachments)} attachments`,
	);

	const customerUser = requireRow(
		users.find((u) => u.email === PLATFORM_ACCOUNTS.customer.email),
		`user ${PLATFORM_ACCOUNTS.customer.email}`,
	);
	seedLog("Seeding notifications, broadcasts, rate-limit overrides and a reward for chosen customers...");
	const notificationsDemo = await seedNotificationsDemo({ customerId: customerUser.id, adminId: adminUser.id, superAdminId: superAdminUser.id }, Date.now());
	seedLog(
		`✅ ${String(notificationsDemo.tenantCustomers)} customer links, ${String(notificationsDemo.testAccountConsents)} test-account consents (opted in), ${String(notificationsDemo.notifications)} notifications, ${String(notificationsDemo.broadcasts)} broadcasts, ${notificationsDemo.devices === "skipped" ? "no push devices (set NOTIFICATIONS_ENCRYPTION_KEYS)" : `${String(notificationsDemo.devices)} push devices`}`,
	);
	seedLog("Seeding notices with a 4K photo or a PDF attached...");
	const attachmentNotices = await seedAttachmentNotices(
		[
			{ userId: superAdminUser.id, surface: "CUSTOMER" },
			{ userId: superAdminUser.id, surface: "ADMIN" },
			{ userId: customerUser.id, surface: "CUSTOMER" },
		],
		superAdminUser.id,
		Date.now(),
	);
	seedLog(`✅ ${String(attachmentNotices)} notices with an attachment`);
	seedLog("Seeding global HTTP audit trail (incl. POS rows), a soft-deleted geo city and an idempotency record...");
	const auditSummary = await seedHttpAuditTrail({ superAdminId: superAdminUser.id, adminId: adminUser.id, userId: customerUser.id });
	seedLog(
		`✅ ${String(auditSummary.auditRows)} audit_logs rows, ${String(auditSummary.softDeletedCities)} soft-deleted city, ${String(auditSummary.idempotencyRecords)} idempotency record`,
	);

	seedLog("Seeding geo reference-data history (retired subtree, enriched city)...");
	const geoDemo = await seedGeoDemo(superAdminUser.id);
	seedLog(`✅ ${String(geoDemo.softDeletedRows)} soft-deleted geo rows, ${String(geoDemo.enrichedCities)} enriched city, ${String(geoDemo.auditRows)} AuditLog rows`);

	seedLog("Seeding self-service profile history (an own edit + a refused impersonated edit)...");
	const profileSummary = await seedOwnProfileHistory({ superAdminId: superAdminUser.id, customerEmail: customerUser.email });
	seedLog(`✅ ${String(profileSummary.editedProfiles)} edited profile, ${String(profileSummary.auditRows)} AuditLog rows`);

	seedLog("Seeding GitHub pull-request links (an expired, rejected token; an unlinked one)...");
	const githubLinks = await seedGithubAccountLinks({ adminId: adminUser.id, superAdminId: superAdminUser.id }, Date.now());
	seedLog(
		githubLinks.status === "seeded"
			? `✅ ${String(githubLinks.links)} GitHub account links${githubLinks.kept > 0 ? ` (${String(githubLinks.kept)} developer's own link kept as it is)` : ""}`
			: "⚠️ GitHub account links skipped: GITHUB_CREDENTIAL_ENCRYPTION_KEYS is not set (run `pnpm tools secrets:generate`)",
	);

	seedLog("Seeding GitHub live updates (one repository on, one turned off, two deliveries)...");
	const githubWebhooks = await seedGithubWebhooks({ adminId: adminUser.id, superAdminId: superAdminUser.id }, Date.now());
	seedLog(`✅ ${String(githubWebhooks.subscriptions)} live-update subscriptions, ${String(githubWebhooks.deliveries)} webhook deliveries`);

	seedLog("Seeding webhooks (the received-webhook log; outgoing endpoints, events and deliveries)...");
	const webhooks = await seedWebhooks(Date.now());
	seedLog(
		webhooks.outbound === "seeded"
			? `✅ ${String(webhooks.received)} received webhooks; ${String(webhooks.endpoints)} outgoing endpoints, ${String(webhooks.events)} events, ${String(webhooks.deliveries)} deliveries`
			: `✅ ${String(webhooks.received)} received webhooks; ⚠️ outgoing webhooks skipped: WEBHOOK_SECRET_ENCRYPTION_KEYS is not set (run \`pnpm tools secrets:generate\`)`,
	);

	seedLog("Seeding docs sync runs (one of each outcome and trigger)...");
	const docsSyncRuns = await seedDocsPublishing(Date.now());
	seedLog(`✅ ${String(docsSyncRuns)} docs sync runs`);

	seedLog("Seeding the operations console (servers, metric history, alerts, backups, load tests)...");
	const developerUser = requireRow(
		allUsers.find((user) => user.email === PLATFORM_ACCOUNTS.developer.email),
		PLATFORM_ACCOUNTS.developer.email,
	);
	const operations = await seedOperations({ superAdminId: superAdminUser.id, developerId: developerUser.id }, Date.now());
	seedLog(
		`✅ Operations: ${String(operations.servers)} servers, ${String(operations.samples)} history rows, ${String(operations.alerts)} alerts, ${String(operations.backups)} backups, ${String(operations.loadTests)} load tests`,
	);

	seedLog("Seeding platform records (outbox history, slug history, soft-deleted catalog rows)...");
	const platformRecords = await seedPlatformRecords({ superAdminId: superAdminUser.id, adminId: adminUser.id, userId: customerUser.id });
	seedLog(
		`✅ ${String(platformRecords.outboxEvents)} outbox events, ${String(platformRecords.slugHistory)} slug history, ${String(platformRecords.softDeletedCatalogRows)} catalog records`,
	);

	seedLog("Replaying the published outbox events through the analytics consumer (AnalyticsEvent, InboxProcessedEvent)...");
	await seedAnalyticsIngest();

	seedLog("Seeding account security (impersonation, MFA recovery, 2FA enrollment, lockout, password history, support access)...");
	await seedAccountSecurity(DEVELOPMENT_ACCOUNT_SECURITY_CAST, seedLog);

	seedLog(`✅ Tenants: ${TENANT_SEED_SLUGS.kl}, ${TENANT_SEED_SLUGS.mlk} (${TENANT_SEED_IDS.klTenant}, ${TENANT_SEED_IDS.mlkTenant})`);

	seedLog(`
🎉 Seed complete! (scenario: development)

📋 Entity counts
──────────────────────────────────────────────
Permissions   : ${String(permissions.length)}
Roles         : ${String(roles.length)}
Users         : ${String(allUsers.length)}
Reset Tokens  : ${String(passwordResetCount)}
Categories    : ${String(sampleSummary.categories)}
Products      : ${String(productSummary.products)}
`);
	printPlatformAccountCredentials();
	printTenantSeedCredentials();
	printMerchantNetworkCredentials();
	printRewardSeedCredentials();
}
