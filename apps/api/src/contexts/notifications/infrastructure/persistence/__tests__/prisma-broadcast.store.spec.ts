import { Prisma, type Broadcast, type BroadcastReport } from "@prisma/client";
import {
	BroadcastListQuerySchema,
	BroadcastReportListQuerySchema,
	epochMs,
	maskEmailAddress,
	PLATFORM_DISPLAY_REGION,
	TenantCustomerListQuerySchema,
	type BroadcastDraftInput,
	type RichTextDocument,
} from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { fragmentSql, fragmentValues, interpolatedSql, RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { BROADCAST_STRIKE_WINDOW_MS } from "../../../domain/broadcasts/broadcast-policy";
import { PrismaBroadcastStore } from "../prisma-broadcast.store";

const NOW = 1_800_000_000_000;
const DAY_MS = 86_400_000;
const TENANT = "33333333-3333-4333-8333-333333333333";
const OTHER_TENANT = "44444444-4444-4444-8444-444444444444";
const AUTHOR = "11111111-1111-4111-8111-111111111111";
const BROADCAST = "55555555-5555-4555-8555-555555555555";
const OTHER_BROADCAST = "66666666-6666-4666-8666-666666666666";
const BODY: RichTextDocument = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Two-for-one coffee." }] }] };
/** The same document as the stored JSON column holds it. */
const BODY_JSON: Prisma.JsonObject = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Two-for-one coffee." }] }] };
const DEFAULT_ZONE = PLATFORM_DISPLAY_REGION.timeZone;
const TENANT_AUDIENCE = { kind: "tenant-customers", claimedWithinDays: 60, redeemed: "any", locationId: null, customerIds: null } satisfies BroadcastDraftInput["audience"];

function draft(overrides: Partial<BroadcastDraftInput> = {}): BroadcastDraftInput {
	return {
		title: "Weekend offer",
		body: BODY,
		audience: TENANT_AUDIENCE,
		channels: ["IN_APP", "PUSH"],
		category: "MARKETING",
		sendMode: "INSTANT",
		sendAt: null,
		localSendAt: null,
		...overrides,
	};
}

function broadcastRow(overrides: Partial<Broadcast> = {}): Broadcast {
	return {
		id: BROADCAST,
		createdAt: BigInt(NOW),
		createdBy: AUTHOR,
		updatedAt: BigInt(NOW),
		updatedBy: AUTHOR,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
		tenantId: TENANT,
		authorUserId: AUTHOR,
		approverUserId: null,
		status: "DRAFT",
		category: "MARKETING",
		title: "Weekend offer",
		body: BODY_JSON,
		audienceFilter: TENANT_AUDIENCE,
		channels: ["IN_APP"],
		sendMode: "INSTANT",
		sendAt: null,
		localSendAt: null,
		startsAt: null,
		sendingWeek: null,
		audienceCount: null,
		sendingStartedAt: null,
		completedAt: null,
		cancelledAt: null,
		pausedAt: null,
		pauseReason: null,
		approvedAt: null,
		...overrides,
	};
}

function reportRow(overrides: Partial<BroadcastReport> = {}): BroadcastReport {
	return {
		id: "77777777-7777-4777-8777-777777777777",
		createdAt: BigInt(NOW),
		createdBy: AUTHOR,
		updatedAt: BigInt(NOW),
		updatedBy: null,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
		broadcastId: BROADCAST,
		tenantId: TENANT,
		reporterUserId: AUTHOR,
		reason: "SPAM",
		note: null,
		status: "OPEN",
		reviewedBy: null,
		reviewedAt: null,
		...overrides,
	};
}

function audienceRow(userId: string, flags: Partial<Record<"left" | "banned" | "staff" | "consent" | "deleted", boolean>> = {}): object {
	return { userId, timeZone: null, left: false, banned: false, staff: false, consent: true, deleted: false, ...flags };
}

describe("PrismaBroadcastStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaBroadcastStore(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	describe("drafts", () => {
		it("creates a draft with every draft column and maps the stored row", async () => {
			prisma.answer("broadcast.create", broadcastRow({ sendAt: BigInt(NOW + DAY_MS), localSendAt: BigInt(NOW), startsAt: BigInt(NOW), approvedAt: BigInt(NOW) }));

			const created = await store.create(TENANT, AUTHOR, draft({ sendAt: epochMs(NOW + DAY_MS), localSendAt: epochMs(NOW) }), NOW);

			expect(prisma.argsOf("broadcast.create")).toEqual([
				{
					data: {
						tenantId: TENANT,
						authorUserId: AUTHOR,
						status: "DRAFT",
						category: "MARKETING",
						title: "Weekend offer",
						body: BODY,
						audienceFilter: TENANT_AUDIENCE,
						channels: ["IN_APP", "PUSH"],
						sendMode: "INSTANT",
						sendAt: BigInt(NOW + DAY_MS),
						localSendAt: BigInt(NOW),
						createdAt: BigInt(NOW),
						updatedAt: BigInt(NOW),
						createdBy: AUTHOR,
						updatedBy: AUTHOR,
					},
				},
			]);
			expect(created).toMatchObject({ id: BROADCAST, status: "DRAFT", sendAt: NOW + DAY_MS, localSendAt: NOW, startsAt: NOW, approvedAt: NOW, createdAt: NOW });
		});

		it("maps every optional timestamp of a stored row", async () => {
			prisma.answer(
				"broadcast.findFirst",
				broadcastRow({ sendingStartedAt: BigInt(1), completedAt: BigInt(2), cancelledAt: BigInt(3), pausedAt: BigInt(4), pauseReason: "reports" }),
			);

			await expect(store.find(BROADCAST)).resolves.toMatchObject({ sendingStartedAt: 1, completedAt: 2, cancelledAt: 3, pausedAt: 4, pauseReason: "reports", sendAt: null });
			expect(prisma.argsOf("broadcast.findFirst")).toEqual([{ where: { id: BROADCAST, isDeleted: false } }]);
		});

		it("finds nothing for a missing broadcast", async () => {
			await expect(store.find(BROADCAST)).resolves.toBeNull();
		});

		it("updates a draft only while it is one, and reads it back", async () => {
			prisma.answer("broadcast.updateMany", { count: 1 }).answer("broadcast.findFirst", broadcastRow());

			await expect(store.updateDraft(BROADCAST, draft(), NOW)).resolves.toMatchObject({ id: BROADCAST });
			expect(prisma.argsOf("broadcast.updateMany")).toMatchObject([
				{ where: { id: BROADCAST, status: "DRAFT", isDeleted: false }, data: { sendAt: null, localSendAt: null, updatedAt: BigInt(NOW) } },
			]);
		});

		it("answers null when the draft is gone or no longer a draft", async () => {
			await expect(store.updateDraft(BROADCAST, draft(), NOW)).resolves.toBeNull();
			expect(prisma.operations()).toEqual(["broadcast.updateMany"]);
		});
	});

	describe("list", () => {
		it("lists one tenant's broadcasts, filtered by status", async () => {
			prisma.answer("broadcast.count", 1).answer("broadcast.findMany", [broadcastRow()]);

			const page = await store.list(TENANT, BroadcastListQuerySchema.parse({ filter: { status: { eq: "DRAFT" } } }));

			expect(page.items).toHaveLength(1);
			expect(prisma.argsOf("broadcast.count")).toEqual([{ where: { AND: [{ isDeleted: false, tenantId: TENANT }, { status: { equals: "DRAFT" } }] } }]);
		});

		it("lets the platform list every tenant's broadcasts or filter to one", async () => {
			await store.list(null, BroadcastListQuerySchema.parse({ filter: { tenantId: { eq: TENANT } } }));
			await store.list(null, BroadcastListQuerySchema.parse({}));

			expect(prisma.argsOf("broadcast.count")).toEqual([
				{ where: { AND: [{ isDeleted: false }, { tenantId: { equals: TENANT } }] } },
				{ where: { AND: [{ isDeleted: false }] } },
			]);
		});

		it("continues after a cursor in creation order", async () => {
			const newer = broadcastRow({ id: OTHER_BROADCAST, createdAt: BigInt(NOW + 1) });
			prisma.answer("broadcast.count", 2).answer("broadcast.findMany", [newer, broadcastRow()]);
			const first = await store.list(TENANT, BroadcastListQuerySchema.parse({ limit: 1 }));
			prisma.reset();
			prisma.answer("broadcast.count", 1).answer("broadcast.findMany", [broadcastRow()]);

			const next = await store.list(TENANT, BroadcastListQuerySchema.parse({ limit: 1, cursor: first.nextCursor }));

			expect(next.items).toMatchObject([{ id: BROADCAST }]);
			expect(prisma.argsOf("broadcast.findMany")).toMatchObject([{ where: { AND: [{}, { OR: [{}, {}] }] } }]);
		});
	});

	describe("moves", () => {
		it("moves a broadcast with every optional field it was given", async () => {
			prisma.answer("broadcast.updateMany", { count: 1 });

			const moved = await store.move(
				BROADCAST,
				["SCHEDULED"],
				"SENDING",
				{
					approverUserId: AUTHOR,
					approvedAt: 1,
					startsAt: 2,
					sendingWeek: "2026-W48",
					sendingStartedAt: 3,
					audienceCount: 4,
					completedAt: 5,
					cancelledAt: 6,
					pausedAt: 7,
					pauseReason: "reports",
				},
				NOW,
			);

			expect(moved).toBe(true);
			expect(prisma.argsOf("broadcast.updateMany")).toEqual([
				{
					where: { id: BROADCAST, status: { in: ["SCHEDULED"] }, isDeleted: false },
					data: {
						status: "SENDING",
						updatedAt: BigInt(NOW),
						approverUserId: AUTHOR,
						approvedAt: BigInt(1),
						startsAt: BigInt(2),
						sendingWeek: "2026-W48",
						sendingStartedAt: BigInt(3),
						audienceCount: 4,
						completedAt: BigInt(5),
						cancelledAt: BigInt(6),
						pausedAt: BigInt(7),
						pauseReason: "reports",
					},
				},
			]);
		});

		it("clears the start and pause times it was given as null, and leaves out what it was not given", async () => {
			const moved = await store.move(BROADCAST, ["PAUSED"], "SCHEDULED", { startsAt: null, pausedAt: null }, NOW);

			expect(moved).toBe(false);
			expect(prisma.argsOf("broadcast.updateMany")).toEqual([
				{ where: { id: BROADCAST, status: { in: ["PAUSED"] }, isDeleted: false }, data: { status: "SCHEDULED", updatedAt: BigInt(NOW), startsAt: null, pausedAt: null } },
			]);
		});

		it("moves only the status and update time when given no fields", async () => {
			await store.move(BROADCAST, ["DRAFT"], "CANCELLED", {}, NOW);

			expect(prisma.argsOf("broadcast.updateMany")).toEqual([
				{ where: { id: BROADCAST, status: { in: ["DRAFT"] }, isDeleted: false }, data: { status: "CANCELLED", updatedAt: BigInt(NOW) } },
			]);
		});

		it("counts the tenant's broadcasts started in a week", async () => {
			prisma.answer("broadcast.count", 3);

			await expect(store.startedInWeek(TENANT, "2026-W48")).resolves.toBe(3);
			expect(prisma.argsOf("broadcast.count")).toEqual([{ where: { tenantId: TENANT, sendingWeek: "2026-W48", sendingStartedAt: { not: null }, isDeleted: false } }]);
		});

		it("lists the scheduled broadcasts due to start, oldest first", async () => {
			prisma.answer("broadcast.findMany", [{ id: BROADCAST }, { id: OTHER_BROADCAST }]);

			await expect(store.dueToStart(NOW, 10)).resolves.toEqual([BROADCAST, OTHER_BROADCAST]);
			expect(prisma.argsOf("broadcast.findMany")).toEqual([
				{ where: { status: "SCHEDULED", isDeleted: false, startsAt: { lte: BigInt(NOW) } }, orderBy: [{ startsAt: "asc" }, { id: "asc" }], take: 10, select: { id: true } },
			]);
		});
	});

	describe("audiences", () => {
		it("keeps reachable customers and counts each reason the rest are left out", async () => {
			prisma.answer("$queryRaw", [
				audienceRow("u-deleted", { deleted: true, staff: true }),
				audienceRow("u-staff", { staff: true }),
				audienceRow("u-banned", { banned: true }),
				audienceRow("u-left", { left: true }),
				audienceRow("u-no-consent", { consent: false }),
				{ ...audienceRow("u-kept"), timeZone: "Asia/Singapore" },
				audienceRow("u-default-zone"),
			]);

			const resolution = await store.tenantAudience(TENANT, TENANT_AUDIENCE, NOW);

			expect(resolution.matched).toBe(7);
			expect(resolution.recipients).toEqual([
				{ userId: "u-kept", timeZone: "Asia/Singapore" },
				{ userId: "u-default-zone", timeZone: DEFAULT_ZONE },
			]);
			expect([...resolution.leftOut.entries()]).toEqual([
				["deleted", 1],
				["staff", 1],
				["banned", 1],
				["left", 1],
				["no-consent", 1],
			]);
			const [sql = ""] = prisma.sqlOf("$queryRaw");
			expect(sql).toContain('FROM public."TenantCustomer" tc');
			const [, , since] = prisma.firstCall("$queryRaw");
			expect(since).toBe(BigInt(NOW - 60 * DAY_MS));
		});

		it("narrows a tenant audience by redemption, location and hand-picked customers", async () => {
			await store.tenantAudience(TENANT, { ...TENANT_AUDIENCE, redeemed: "redeemed", locationId: "loc-1", customerIds: ["u-1", "u-2"] }, NOW);
			await store.tenantAudience(TENANT, { ...TENANT_AUDIENCE, redeemed: "not-redeemed" }, NOW);

			const fragments = prisma.callsTo("$queryRaw").map(interpolatedSql);
			expect(fragments).toEqual([
				[
					'AND tc."lastRedeemedAt" IS NOT NULL',
					'AND EXISTS (SELECT 1 FROM public."RewardRedemption" rr WHERE rr."tenantId" = tc."tenantId" AND rr."userId" = tc."userId" AND rr."locationId" = ? AND rr."isDeleted" = false)',
					'AND tc."userId" IN (?,?)',
				],
				['AND tc."lastRedeemedAt" IS NULL', "", ""],
			]);
		});

		it("reaches every chosen surface of the platform, with consent not required", async () => {
			prisma.answer("$queryRaw", [audienceRow("u-1", { consent: false })]);

			const resolution = await store.platformAudience({
				kind: "platform-users",
				surfaces: ["CUSTOMER", "MERCHANT", "ADMIN"],
				signedUpAfter: epochMs(NOW),
				tenantStates: ["ACTIVE"],
			});

			expect(resolution.recipients).toEqual([{ userId: "u-1", timeZone: DEFAULT_ZONE }]);
			const [, clauses, signedUp] = prisma.firstCall("$queryRaw");
			expect(fragmentSql(clauses)).toContain('t."lifecycleState"::text IN');
			expect(fragmentSql(clauses)).toContain("UserRole");
			expect(fragmentValues(signedUp)).toEqual([BigInt(NOW)]);
		});

		it("reaches merchants of any tenant state, and leaves out the surfaces not chosen", async () => {
			await store.platformAudience({ kind: "platform-users", surfaces: ["MERCHANT"], signedUpAfter: null, tenantStates: null });

			const [, clauses, signedUp] = prisma.firstCall("$queryRaw");
			const sql = fragmentSql(clauses);
			expect(sql).toContain("m.status = 'ACTIVE'");
			expect(sql).not.toContain("lifecycleState");
			expect(sql).not.toContain("UserRole");
			expect(signedUp).toBe(Prisma.empty);
		});

		it("leaves merchants out when only customers and admins are chosen", async () => {
			await store.platformAudience({ kind: "platform-users", surfaces: ["CUSTOMER", "ADMIN"], signedUpAfter: null, tenantStates: null });

			const [, clauses] = prisma.firstCall("$queryRaw");
			expect(fragmentSql(clauses)).not.toContain("m.status = 'ACTIVE'");
		});
	});

	describe("tenant state and results", () => {
		it("reads a tenant's broadcasting state", async () => {
			prisma.answer(
				"tenant.findFirst",
				{ displayName: "Kopi", lifecycleState: "ACTIVE", broadcastsDisabledAt: null },
				{ displayName: "Kopi", lifecycleState: "SUSPENDED", broadcastsDisabledAt: BigInt(NOW) },
				null,
			);

			await expect(store.tenantState(TENANT)).resolves.toEqual({ displayName: "Kopi", active: true, broadcastsDisabledAt: null });
			await expect(store.tenantState(TENANT)).resolves.toEqual({ displayName: "Kopi", active: false, broadcastsDisabledAt: NOW });
			await expect(store.tenantState(TENANT)).resolves.toBeNull();
		});

		it("sums the deliveries of each channel, with suppressions by reason and engagement per channel", async () => {
			prisma.answer(
				"$queryRaw",
				[
					{ channel: "PUSH", status: "DELIVERED", reason: null, opened: true, n: 3 },
					{ channel: "PUSH", status: "SENT", reason: null, opened: false, n: 2 },
					{ channel: "PUSH", status: "FAILED", reason: null, opened: false, n: 1 },
					{ channel: "PUSH", status: "SUPPRESSED", reason: null, opened: false, n: 4 },
					{ channel: "PUSH", status: "SUPPRESSED", reason: "suppressed-destination", opened: false, n: 1 },
					{ channel: "IN_APP", status: "SENT", reason: null, opened: false, n: 5 },
				],
				[{ read: 2, total: 5 }],
			);

			const results = await store.results(BROADCAST);

			expect(results).toEqual(
				expect.arrayContaining([
					{ channel: "PUSH", targeted: 11, delivered: 5, failed: 1, suppressed: [{ reason: "suppressed-destination", count: 5 }], engaged: 3 },
					{ channel: "IN_APP", targeted: 5, delivered: 5, failed: 0, suppressed: [], engaged: 2 },
					expect.objectContaining({ channel: "EMAIL", targeted: 0, engaged: null }),
				]),
			);
		});
	});

	describe("reports", () => {
		it("counts each broadcast's open reports, and skips the query for none", async () => {
			prisma.answer("broadcastReport.groupBy", [{ broadcastId: BROADCAST, _count: { _all: 2 } }]);

			await expect(store.openReportCounts([])).resolves.toEqual(new Map());
			await expect(store.openReportCounts([BROADCAST])).resolves.toEqual(new Map([[BROADCAST, 2]]));
			expect(prisma.argsOf("broadcastReport.groupBy")).toEqual([
				{ by: ["broadcastId"], where: { broadcastId: { in: [BROADCAST] }, status: "OPEN", isDeleted: false }, _count: { _all: true } },
			]);
		});

		it("knows whether a user received a broadcast in the app", async () => {
			prisma.answer("inAppNotification.count", 1, 0);

			await expect(store.receivedBy(BROADCAST, AUTHOR)).resolves.toBe(true);
			await expect(store.receivedBy(BROADCAST, AUTHOR)).resolves.toBe(false);
		});

		it("adds a user's report once", async () => {
			prisma.answer("broadcastReport.createMany", { count: 1 }, { count: 0 });

			await expect(store.addReport(BROADCAST, TENANT, AUTHOR, "SPAM", "too many", NOW)).resolves.toBe(true);
			await expect(store.addReport(BROADCAST, TENANT, AUTHOR, "SPAM", null, NOW)).resolves.toBe(false);
			expect(prisma.argsOf("broadcastReport.createMany")).toContainEqual({
				data: [
					{
						broadcastId: BROADCAST,
						tenantId: TENANT,
						reporterUserId: AUTHOR,
						reason: "SPAM",
						note: "too many",
						status: "OPEN",
						createdAt: BigInt(NOW),
						updatedAt: BigInt(NOW),
						createdBy: AUTHOR,
					},
				],
				skipDuplicates: true,
			});
		});

		it("lists reports with each broadcast's title, tenant name and strikes in the window", async () => {
			const reports = [
				reportRow({ reviewedAt: BigInt(NOW), deletedAt: BigInt(NOW), note: "spam" }),
				reportRow({ id: "88888888-8888-4888-8888-888888888888", tenantId: OTHER_TENANT, broadcastId: OTHER_BROADCAST }),
				reportRow({ id: "99999999-9999-4999-8999-999999999999", tenantId: null }),
			];
			prisma
				.answer("broadcastReport.count", 3)
				.answer("broadcastReport.findMany", reports)
				.answer("broadcast.findMany", [{ id: BROADCAST, title: "Weekend offer" }])
				.answer("tenant.findMany", [{ id: TENANT, displayName: "Kopi" }])
				.answer("tenantBroadcastStrike.groupBy", [{ tenantId: TENANT, _count: { _all: 2 } }]);

			const page = await store.listReports(BroadcastReportListQuerySchema.parse({ filter: { status: { eq: "OPEN" } } }), NOW);

			expect(page.items).toMatchObject([
				{ broadcastTitle: "Weekend offer", tenantName: "Kopi", tenantStrikesInWindow: 2, reviewedAt: NOW, deletedAt: NOW, note: "spam" },
				{ broadcastTitle: "", tenantName: null, tenantStrikesInWindow: 0, reviewedAt: null, deletedAt: null },
				{ tenantName: null, tenantStrikesInWindow: 0 },
			]);
			expect(prisma.argsOf("broadcastReport.count")).toEqual([{ where: { AND: [{ isDeleted: false }, { status: { equals: "OPEN" } }] } }]);
			expect(prisma.argsOf("tenantBroadcastStrike.groupBy")).toEqual([
				{
					by: ["tenantId"],
					where: { tenantId: { in: [TENANT, OTHER_TENANT] }, issuedAt: { gte: BigInt(NOW - BROADCAST_STRIKE_WINDOW_MS) }, isDeleted: false },
					_count: { _all: true },
				},
			]);
		});

		it("skips the strike count when no listed report names a tenant, and continues after a cursor", async () => {
			const newer = reportRow({ id: "88888888-8888-4888-8888-888888888888", tenantId: null, createdAt: BigInt(NOW + 1) });
			prisma.answer("broadcastReport.count", 2).answer("broadcastReport.findMany", [newer, reportRow({ tenantId: null })]);
			const first = await store.listReports(BroadcastReportListQuerySchema.parse({ limit: 1 }), NOW);
			prisma.reset();
			prisma.answer("broadcastReport.count", 1).answer("broadcastReport.findMany", [reportRow({ tenantId: null })]);

			const next = await store.listReports(BroadcastReportListQuerySchema.parse({ limit: 1, cursor: first.nextCursor }), NOW);

			expect(next.items).toHaveLength(1);
			expect(prisma.operations()).not.toContain("tenantBroadcastStrike.groupBy");
		});

		it("finds a report's broadcast and tenant", async () => {
			prisma.answer("broadcastReport.findFirst", { broadcastId: BROADCAST, tenantId: TENANT });

			await expect(store.reportTarget("r-1")).resolves.toEqual({ broadcastId: BROADCAST, tenantId: TENANT });
			expect(prisma.argsOf("broadcastReport.findFirst")).toEqual([{ where: { id: "r-1", isDeleted: false }, select: { broadcastId: true, tenantId: true } }]);
		});

		it("closes a broadcast's open reports with the decision", async () => {
			await store.closeReports(BROADCAST, "UPHELD", AUTHOR, NOW);

			expect(prisma.argsOf("broadcastReport.updateMany")).toEqual([
				{
					where: { broadcastId: BROADCAST, status: "OPEN", isDeleted: false },
					data: { status: "UPHELD", reviewedBy: AUTHOR, reviewedAt: BigInt(NOW), updatedAt: BigInt(NOW) },
				},
			]);
		});
	});

	describe("strikes and tenant controls", () => {
		it("adds a strike once per broadcast and counts strikes since a time", async () => {
			prisma.answer("tenantBroadcastStrike.count", 2);

			await store.addStrike(TENANT, BROADCAST, AUTHOR, NOW);

			await expect(store.strikesSince(TENANT, NOW - 1)).resolves.toBe(2);
			expect(prisma.argsOf("tenantBroadcastStrike.createMany")).toEqual([
				{
					data: [{ tenantId: TENANT, broadcastId: BROADCAST, issuedBy: AUTHOR, issuedAt: BigInt(NOW), createdAt: BigInt(NOW), updatedAt: BigInt(NOW), createdBy: AUTHOR }],
					skipDuplicates: true,
				},
			]);
			expect(prisma.argsOf("tenantBroadcastStrike.count")).toEqual([{ where: { tenantId: TENANT, issuedAt: { gte: BigInt(NOW - 1) }, isDeleted: false } }]);
		});

		it("disables a tenant's broadcasting once and pauses its scheduled broadcasts", async () => {
			prisma.answer("broadcast.updateMany", { count: 2 });

			await store.disableTenantBroadcasting(TENANT, NOW);

			await expect(store.pauseScheduledOfTenant(TENANT, "strikes", NOW)).resolves.toBe(2);
			expect(prisma.argsOf("tenant.updateMany")).toEqual([
				{ where: { id: TENANT, broadcastsDisabledAt: null }, data: { broadcastsDisabledAt: BigInt(NOW), updatedAt: BigInt(NOW) } },
			]);
			expect(prisma.argsOf("broadcast.updateMany")).toEqual([
				{
					where: { tenantId: TENANT, status: "SCHEDULED", isDeleted: false },
					data: { status: "PAUSED", pausedAt: BigInt(NOW), pauseReason: "strikes", updatedAt: BigInt(NOW) },
				},
			]);
		});
	});

	describe("customers", () => {
		const customer = {
			userId: AUTHOR,
			fullName: "Ann",
			email: "ann@example.com",
			firstClaimedAt: String(NOW - DAY_MS),
			lastClaimedAt: String(NOW),
			claimCount: 3,
			lastRedeemedAt: String(NOW),
			unreachableReason: null,
		};

		it("pages a tenant's customers with masked emails, newest claim first by default", async () => {
			prisma.answer("$queryRaw", [customer, { ...customer, email: null, lastRedeemedAt: null, unreachableReason: "banned" }], [{ n: 45 }]);

			const page = await store.customers(TENANT, TenantCustomerListQuerySchema.parse({ page: 2 }));

			expect(page).toMatchObject({ total: 45, page: 2, totalPages: 3, hasNext: true, hasPrevious: true, nextCursor: null });
			expect(page.items).toMatchObject([
				{ maskedEmail: maskEmailAddress("ann@example.com"), lastRedeemedAt: NOW, firstClaimedAt: NOW - DAY_MS },
				{ maskedEmail: null, lastRedeemedAt: null, unreachableReason: "banned" },
			]);
			const [, base, order, direction, , limit, offset] = prisma.firstCall("$queryRaw");
			expect(fragmentSql(base)).not.toContain('WHERE "unreachableReason" IS NULL');
			expect(fragmentSql(order)).toBe('"lastClaimedAt"');
			expect(fragmentSql(direction)).toBe("DESC");
			expect([limit, offset]).toEqual([20, 20]);
		});

		it("searches, looks people up by id, keeps the reachable only and sorts by any sortable column", async () => {
			prisma.answer("$queryRaw", [], [{ n: 0 }]);

			const sorted = async (sort: string, extra: object = {}): Promise<readonly string[]> => {
				prisma.reset();
				prisma.answer("$queryRaw", [], [{ n: 0 }]);
				const page = await store.customers(TENANT, TenantCustomerListQuerySchema.parse({ sort, ...extra }));
				expect(page).toMatchObject({ totalPages: 1, hasNext: false, hasPrevious: false });
				const [, base, order, direction] = prisma.firstCall("$queryRaw");
				return [base, order, direction].map((fragment) => fragmentSql(fragment) ?? "");
			};

			const [base, firstOrder, ascending] = await sorted("firstClaimedAt", { search: "ann", reachableOnly: "true", ids: AUTHOR });
			expect(base).toContain("ILIKE");
			expect(base).toContain("ANY(");
			expect(base).toContain('WHERE "unreachableReason" IS NULL');
			expect([firstOrder, ascending]).toEqual(['"firstClaimedAt"', "ASC"]);
			const [, claimOrder] = await sorted("-claimCount");
			expect(claimOrder).toBe('"claimCount"');
			const [, lastOrder] = await sorted("lastClaimedAt");
			expect(lastOrder).toBe('"lastClaimedAt"');
		});
	});
});
