import { epochMs, SignupReferralRefereeListQuerySchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import { PrismaReadExecutor } from "../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import type { RefereeAttributionPort, ReferableRewardLookupPort, RewardReferralLinkScope } from "../../application/ports/reward-referral-links.port";
import type { SignupReferralAuditPort } from "../../application/ports/signup-referral-audit.port";
import { PrismaRewardReferralLinkTransactions } from "../persistence/prisma-reward-referral-links";
import { PrismaSignupReferralCodeMaintenance } from "../persistence/prisma-signup-referral-jobs";
import { PrismaSignupReferralReadRepository } from "../persistence/prisma-signup-referral.read-repository";
import { createReferralsTransactionalPorts } from "../persistence/referrals-transactional-ports";
import { findCodeForValidation } from "../persistence/signup-referral.queries";
import { referralsEraser } from "../personal-data/referrals-erasure";
import { ReferralsPersonalDataExporter } from "../personal-data/referrals-personal-data.exporter";

const USER = "11111111-1111-4111-8111-111111111111";
const REFEREE = "22222222-2222-4222-8222-222222222222";
const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
const PERSON: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: "33333333-3333-4333-8333-333333333333",
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const REWARDS: ReferableRewardLookupPort = { isReferable: () => Promise.resolve(true) };
const REFEREES: RefereeAttributionPort = { setPending: () => Promise.resolve(true) };
const NO_AUDIT: SignupReferralAuditPort = { recordCodeIssued: () => Promise.resolve() };

describe("PrismaRewardReferralLinkTransactions", () => {
	const prisma = new RecordingPrisma();
	const links = new PrismaRewardReferralLinkTransactions(
		prisma.transactions(),
		{ forTransaction: (): ReferableRewardLookupPort => REWARDS },
		{ forTransaction: (): RefereeAttributionPort => REFEREES },
	);

	beforeEach(() => {
		prisma.reset();
	});

	it("mints a link under the referrer's lock, counting their open links", async () => {
		prisma.answer("$executeRaw", 1).answer("rewardReferral.count", 2);

		const minted = await links.createLink(USER, async (scope: RewardReferralLinkScope): Promise<readonly [boolean, number]> => {
			const locked = await scope.lockReferrer(USER);
			const open = await scope.countOpenLinks(USER, "reward-1");
			await scope.insertLink({ referralId: "ref-1", referrerUserId: USER, rewardId: "reward-1", attributionToken: "token-1", now: NOW });
			return [locked, open];
		});

		expect(minted).toStrictEqual([true, 2]);
		expect(prisma.argsOf("rewardReferral.count")).toStrictEqual([
			{ where: { referrerUserId: USER, rewardId: "reward-1", status: "PENDING", refereeUserId: null, isDeleted: false } },
		]);
		expect(prisma.argsOf("rewardReferral.create")).toMatchObject([{ data: { id: "ref-1", status: "PENDING", createdAt: NOW, createdBy: USER } }]);
	});

	it("cannot lock a referrer who is gone", async () => {
		prisma.answer("$executeRaw", 0);

		await expect(links.createLink(USER, (scope: RewardReferralLinkScope): Promise<boolean> => scope.lockReferrer(USER))).resolves.toBe(false);
	});

	it("finds an open link by its token while recording an attribution, or none", async () => {
		prisma.answer("rewardReferral.findFirst", { rewardId: "reward-1", referrerUserId: USER, refereeUserId: null }, null);

		const found = await links.recordAttribution(REFEREE, async (scope: RewardReferralLinkScope) => ({
			link: await scope.findLink("token-1"),
			missing: await scope.findLink("token-9"),
			ports: [scope.rewards, scope.referees],
		}));

		expect(found).toStrictEqual({ link: { rewardId: "reward-1", referrerUserId: USER, refereeUserId: null }, missing: null, ports: [REWARDS, REFEREES] });
	});
});

describe("PrismaSignupReferralCodeMaintenance", () => {
	const prisma = new RecordingPrisma();
	const maintenance = new PrismaSignupReferralCodeMaintenance(prisma.transactions(), { forTransaction: (): SignupReferralAuditPort => NO_AUDIT });

	beforeEach(() => {
		prisma.reset();
	});

	it("lists the users needing a code, from the start or after a cursor", async () => {
		prisma.answer("user.findMany", [{ id: USER }], [{ id: REFEREE }]);

		await expect(maintenance.listUserIdsNeedingCode(NOW, 1, null)).resolves.toStrictEqual([USER]);
		await expect(maintenance.listUserIdsNeedingCode(NOW, 1, USER)).resolves.toStrictEqual([REFEREE]);
		expect(prisma.argsOf("user.findMany")).toMatchObject([
			{ where: { isDeleted: false, signupReferralCodes: { none: { isDeleted: false, expiresAt: { gt: BigInt(NOW) } } } }, take: 1 },
			{ where: { id: { gt: USER } } },
		]);
	});

	it("skips a user whose row vanished between the lock and the read", async () => {
		prisma.answer("$executeRaw", 1).answer("user.findUnique", null);

		await expect(maintenance.issueCodeIfDue(USER, NOW)).resolves.toBe("skipped");
	});
});

describe("PrismaSignupReferralReadRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaSignupReferralReadRepository(new PrismaReadExecutor(prisma.transactions()), prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("reads the dashboard facts, with or without a code", async () => {
		prisma.answer("user.findFirst", { isDeleted: false, isActive: true }).answer("signupReferralCode.findFirst", { code: "ABCD2345", expiresAt: BigInt(LATER) }, null);

		await expect(repository.dashboardFacts(PERSON, USER)).resolves.toStrictEqual({
			account: { isDeleted: false, isActive: true },
			latestCode: { code: "ABCD2345", expiresAt: LATER },
		});
		await expect(repository.dashboardFacts(PERSON, USER)).resolves.toStrictEqual({ account: { isDeleted: false, isActive: true }, latestCode: null });
	});

	it("lists referees page after page with their names (blank for an unreadable one), and an empty page without a name read", async () => {
		prisma
			.answer(
				"signupReferral.findMany",
				[
					{ id: "sr-1", refereeUserId: REFEREE, createdAt: BigInt(NOW), successfulAt: BigInt(LATER) },
					{ id: "sr-2", refereeUserId: "gone", createdAt: BigInt(NOW), successfulAt: null },
				],
				[],
			)
			.answer("signupReferral.count", 3)
			.answer("user.findMany", [{ id: REFEREE, fullName: "Ann Lee" }]);

		const first = await repository.listReferees(PERSON, USER, SignupReferralRefereeListQuerySchema.parse({ limit: "2" }));
		const next = await repository.listReferees(PERSON, USER, SignupReferralRefereeListQuerySchema.parse({ limit: "2", cursor: first.nextCursor }));
		await repository.listReferees(PERSON, USER, SignupReferralRefereeListQuerySchema.parse({ limit: "2", page: "2" }));

		expect(first.items).toStrictEqual([
			{ fullName: "Ann Lee", createdAt: NOW, status: "redeemed" },
			{ fullName: "", createdAt: NOW, status: "not_redeemed" },
		]);
		expect(next.items).toStrictEqual([]);
		expect(prisma.callsTo("user.findMany")).toHaveLength(1);
	});

	it("finds a code to validate as a system operation", async () => {
		prisma.answer("signupReferralCode.findUnique", null);

		await expect(repository.findCodeForValidation("ABCD2345")).resolves.toBeNull();
	});

	it("summarises the referral behind each admin account, reading nothing for an empty page", async () => {
		prisma.answer("signupReferral.findMany", [{ refereeUserId: REFEREE, successfulAt: null, referrerUser: { id: USER, fullName: "Bob Tan" } }]);

		await expect(repository.summariesForReferees([])).resolves.toStrictEqual(new Map());
		await expect(repository.summariesForReferees([REFEREE])).resolves.toStrictEqual(
			new Map([[REFEREE, { referrer: { id: USER, fullName: "Bob Tan" }, status: "not_redeemed" }]]),
		);
		expect(prisma.callsTo("signupReferral.findMany")).toHaveLength(1);
	});
});

describe("the referral code queries", () => {
	it("reads a code with its owner's latest code, or none", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer(
			"signupReferralCode.findUnique",
			{ id: "code-1", userId: USER, expiresAt: BigInt(LATER), isDeleted: false, user: { isDeleted: false, isActive: true, signupReferralCodes: [] } },
			null,
		);

		await expect(findCodeForValidation(prisma.client, "ABCD2345")).resolves.toStrictEqual({
			id: "code-1",
			userId: USER,
			expiresAt: BigInt(LATER),
			isDeleted: false,
			owner: { isDeleted: false, isActive: true, latestCodeId: null },
		});
		await expect(findCodeForValidation(prisma.client, "ABCD2345")).resolves.toBeNull();
	});

	it("issues a first code on the caller's transaction", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("signupReferralCode.createMany", { count: 1 });

		await createReferralsTransactionalPorts(prisma.client).signupReferrals.issueFirstCode(USER, NOW);

		expect(prisma.callsTo("signupReferralCode.createMany")).toHaveLength(1);
	});
});

describe("referrals' personal data", () => {
	it("erases the person's invite codes", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("signupReferralCode.deleteMany", { count: 2 });

		await expect(
			referralsEraser(prisma.transactions()).erase({ userId: USER, email: "ann@acme.test", actor: systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "erasure", null) }),
		).resolves.toBe(2);
		expect(prisma.argsOf("signupReferralCode.deleteMany")).toStrictEqual([{ where: { userId: USER } }]);
	});

	it("exports the person's codes and referrals, naming only their own role in each", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("signupReferralCode.findMany", [{ id: "code-1", code: "ABCD2345" }]).answer("signupReferral.findMany", [
			{ id: "sr-1", referrerUserId: USER, createdAt: BigInt(NOW), successfulAt: null, isDeleted: false },
			{ id: "sr-2", referrerUserId: REFEREE, createdAt: BigInt(NOW), successfulAt: null, isDeleted: false },
		]);

		const exported = await new ReferralsPersonalDataExporter(prisma.transactions()).export({ actor: PERSON, userId: USER });

		expect(exported.records).toBe(3);
		expect(exported.data).toMatchObject({
			signupReferrals: [
				{ id: "sr-1", yourRole: "referrer" },
				{ id: "sr-2", yourRole: "referred" },
			],
		});
	});
});
