import { Readable } from "node:stream";

import type { Prisma, StoredFile } from "@prisma/client";
import { QUEUE_NAMES, type FileDownloadDisposition, type FileDownloadResponse } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { storedFile } from "../../../../../e2e/support/file-lifecycle-fakes";
import { TEST_RESOLVE_PUBLIC_URL } from "../../../../../e2e/support/public-urls";
import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import { TransactionalEventCollector } from "../../../../platform/application/events/transactional-event-collector";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import type { MaintenanceSchedulerQueue } from "../../../../platform/infrastructure/jobs/maintenance-scheduler";
import type { MaintenanceSchedulerRegistry } from "../../../../platform/infrastructure/jobs/maintenance-scheduler.registry";
import type { RlsTransactionScope } from "../../../../platform/infrastructure/unit-of-work/actor-to-rls-context";
import { FileCategoryAccessRegistry, FileReferenceGuardRegistry, type BindableFile, type FileReferencePort, type StoredFileAccess } from "../../../files/public-api";
import type { TenantDisplayData, TenantFileAccessPort } from "../../../tenancy/public-api";
import { REWARDS_ADMIN_REVIEW_OPERATION, MARKETPLACE_REWARDS_READ_OPERATION } from "../../application/ports/rewards.tokens";
import { LegalAcceptance } from "../../domain/aggregates/legal-acceptance.aggregate";
import { Reward } from "../../domain/aggregates/reward.aggregate";
import { NOW, REVIEWER_ID, REWARD_ID, TENANT_ID, rewardState } from "../../domain/__tests__/reward-state.fixture";
import { RewardImagesInvalidError } from "../../domain/errors/reward.errors";
import { RewardImageDeliveryAdapter } from "../adapters/reward-image-delivery.adapter";
import { RewardsAutoPublishScheduler } from "../adapters/rewards-auto-publish.scheduler";
import { createRewardsTransactionalPorts } from "../adapters/rewards-transactional-ports";
import { TenantDisplayAdapter } from "../adapters/tenant-display.adapter";
import { UuidIdGenerator } from "../adapters/uuid-id-generator";
import { RewardsIntegrationEventsMapper } from "../outbox/rewards-integration-events.mapper";
import { PrismaLegalAcceptanceReadRepository } from "../persistence/prisma-legal-acceptance.read-repository";
import { PrismaLegalAcceptanceRepository } from "../persistence/prisma-legal-acceptance.repository";
import { RewardImageFileScopeFactory } from "../persistence/prisma-reward-image-files";
import {
	PrismaLegalAcceptanceCheck,
	PrismaRewardAuditWriter,
	PrismaRewardRedemptionFacts,
	PrismaRewardViewAdapter,
	PrismaTenantStoresAdapter,
	RewardImageFilesAdapter,
} from "../persistence/prisma-reward-transactional.adapters";
import { buildRewardRow } from "../persistence/__tests__/reward-row.fixture";
import { RewardsFileRegistrations } from "../persistence/rewards-file-registrations";
import { RewardsReadSession } from "../persistence/rewards-read-session";
import { RewardsScopeFactory } from "../persistence/rewards-scope.factory";
import { rewardsEraser } from "../personal-data/rewards-erasure";
import { RewardsQueueModule } from "../queue/rewards-queue.module";
import { rewardsQueueImports } from "../queue/rewards-queue.wiring";

const USER = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "66666666-6666-4666-8666-666666666666";
const OTHER_FILE_ID = "77777777-7777-4777-8777-777777777777";
const STORE = "88888888-8888-4888-8888-888888888888";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const NOT_USED = new Error("not used here");
const PERSON: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: TENANT_ID,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const QUEUE: MaintenanceSchedulerQueue = {
	getJobSchedulers: () => Promise.reject(NOT_USED),
	removeJobScheduler: () => Promise.reject(NOT_USED),
	getJobs: () => Promise.reject(NOT_USED),
	upsertJobScheduler: () => Promise.reject(NOT_USED),
};

let prisma: RecordingPrisma;
let scopes: string[];

/** A read session over the recording client, noting the RLS context each read ran in. */
function session(): RewardsReadSession {
	return new RewardsReadSession({
		withRlsContext: <T>(scope: RlsTransactionScope, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
			scopes.push(scope.reason ?? scope.context.kind);
			return work(prisma.client);
		},
	});
}

beforeEach(() => {
	prisma = new RecordingPrisma();
	scopes = [];
});

describe("rewards' wiring", () => {
	it("imports the queue workers only with Redis, and schedules auto-publish only on BullMQ", () => {
		const added: string[] = [];
		const schedulers: Pick<MaintenanceSchedulerRegistry, "add"> = {
			add: (_queue, definition): void => {
				added.push(`${definition.queueName}:${definition.schedulerId}`);
			},
		};

		new RewardsAutoPublishScheduler(schedulers, { useBullMq: false }, QUEUE).onModuleInit();
		new RewardsAutoPublishScheduler(schedulers, { useBullMq: true }, QUEUE).onModuleInit();

		expect(rewardsQueueImports("redis://localhost:6379")).toStrictEqual([RewardsQueueModule]);
		expect(rewardsQueueImports(undefined)).toStrictEqual([]);
		expect(added).toStrictEqual([`${QUEUE_NAMES.rewardsAutoPublish}:rewards-auto-publish`]);
	});

	it("registers the reward image category's access rule and its in-use guard", () => {
		const access = new FileCategoryAccessRegistry();
		const guards = new FileReferenceGuardRegistry<Prisma.TransactionClient>();
		const asked: string[] = [];
		const tenantFiles: TenantFileAccessPort = {
			ruleFor: (categories) => {
				asked.push(...categories);
				return { categories, assertCanUpload: () => Promise.reject(NOT_USED), assertCanAct: () => Promise.reject(NOT_USED) };
			},
		};

		new RewardsFileRegistrations(access, guards, tenantFiles).onModuleInit();

		expect(asked).toStrictEqual(["REWARD_IMAGE"]);
		expect(guards.deletionScopeFor("REWARD_IMAGE")).toBe("actor");
	});

	it("builds the rewards scope and the ports other contexts use, on one transaction", () => {
		const events = new TransactionalEventCollector();

		const scope = new RewardsScopeFactory({ resolve: TEST_RESOLVE_PUBLIC_URL }).create(prisma.client, events);
		const ports = createRewardsTransactionalPorts(prisma.client);

		expect(scope.events).toBe(events);
		expect(Object.keys(ports)).toStrictEqual(["inventory", "audit", "legal", "redemptionFacts"]);
	});

	it("mints UUID row ids", () => {
		expect(new UuidIdGenerator().next()).toMatch(UUID);
	});

	it("maps review decisions to reward.platform outbox records, and nothing else", () => {
		const mapper = new RewardsIntegrationEventsMapper();
		const approved = Reward.rehydrate(rewardState("PENDING_REVIEW"));
		approved.approve(REVIEWER_ID, NOW);
		const rejected = Reward.rehydrate(rewardState("PENDING_REVIEW"));
		rejected.reject(REVIEWER_ID, "Blurry photo", NOW);
		const published = Reward.rehydrate(rewardState("PENDING_REVIEW"));
		published.autoPublish(NOW);
		const events = [...approved.pullEvents(), ...rejected.pullEvents(), ...published.pullEvents()];

		expect(events.map((event) => mapper.map(event)?.payload)).toMatchObject([
			{ event: "reward.approved", actorUserId: REVIEWER_ID, tenantId: TENANT_ID, metadata: { rewardId: REWARD_ID } },
			{ event: "reward.rejected", actorUserId: REVIEWER_ID },
			{ event: "reward.auto_published", actorUserId: null },
		]);
		const revised = Reward.rehydrate(rewardState("DRAFT"));
		revised.changeMinimumTier("GOLD", { actorId: USER, locationIds: null }, NOW);
		expect(revised.pullEvents().map((event) => mapper.map(event))).toStrictEqual([null]);
	});
});

describe("rewards' adapters over other contexts", () => {
	it("names each merchant of a page once, with its logo or none", async () => {
		const asked: string[][] = [];
		const kopi: TenantDisplayData = {
			tenantId: TENANT_ID,
			slug: "kopi",
			displayName: "Kopi",
			timeZone: "UTC",
			logo: { fileId: FILE_ID, url: "https://cdn.test/logo.png", sources: [{ url: "https://cdn.test/logo-64.webp", width: 64 }] },
		};
		const bare: TenantDisplayData = { tenantId: USER, slug: "bare", displayName: "Bare", timeZone: "UTC", logo: null };
		const display = new TenantDisplayAdapter({
			getDisplayData: (tenantIds: readonly string[]): Promise<ReadonlyMap<string, TenantDisplayData>> => {
				asked.push([...tenantIds]);
				return Promise.resolve(
					new Map([
						[TENANT_ID, kopi],
						[USER, bare],
					]),
				);
			},
			listOwnerUserIds: (): Promise<readonly string[]> => Promise.reject(NOT_USED),
		});

		await expect(display.displayData([])).resolves.toStrictEqual(new Map());
		await expect(display.displayData([TENANT_ID, TENANT_ID, USER])).resolves.toStrictEqual(
			new Map([
				[TENANT_ID, { displayName: "Kopi", logoUrl: "https://cdn.test/logo.png", logoSources: [{ url: "https://cdn.test/logo-64.webp", width: 64 }] }],
				[USER, { displayName: "Bare", logoUrl: null, logoSources: [] }],
			]),
		);
		expect(asked).toStrictEqual([[TENANT_ID, USER]]);
	});

	it("signs a reviewer's download of a READY reward image, or none for a missing pair or an unsigned file", async () => {
		const file = storedFile({ id: FILE_ID, status: "READY", originalName: "kuih.webp" });
		const downloads = [
			{ fileId: FILE_ID, status: "READY", downloadUrl: "https://storage.test/kuih", expiresAt: NOW },
			{ fileId: FILE_ID, status: "READY", downloadUrl: null, expiresAt: null },
			{ fileId: FILE_ID, status: "READY", downloadUrl: "https://storage.test/kuih", expiresAt: null },
		] satisfies FileDownloadResponse[];
		const answers = downloads.values();
		const files: Pick<StoredFileAccess, "createDownloadUrl" | "createZipArchive"> = {
			createDownloadUrl: (_file: StoredFile, _disposition?: FileDownloadDisposition): Promise<FileDownloadResponse> => {
				const next = answers.next();
				return next.done === true ? Promise.reject(NOT_USED) : Promise.resolve(next.value);
			},
			createZipArchive: (): Readable => Readable.from([]),
		};
		prisma.answer("rewardImage.findFirst", { file }, null, { file }, { file });
		const delivery = new RewardImageDeliveryAdapter(session(), files);

		await expect(delivery.downloadUrl(PERSON, REWARD_ID, FILE_ID)).resolves.toStrictEqual({
			fileId: FILE_ID,
			fileName: "kuih.webp",
			downloadUrl: "https://storage.test/kuih",
			expiresAt: NOW,
		});
		await expect(delivery.downloadUrl(PERSON, REWARD_ID, FILE_ID)).resolves.toBeNull();
		await expect(delivery.downloadUrl(PERSON, REWARD_ID, FILE_ID)).resolves.toBeNull();
		await expect(delivery.downloadUrl(PERSON, REWARD_ID, FILE_ID)).resolves.toBeNull();
		expect(scopes).toStrictEqual([REWARDS_ADMIN_REVIEW_OPERATION, REWARDS_ADMIN_REVIEW_OPERATION, REWARDS_ADMIN_REVIEW_OPERATION, REWARDS_ADMIN_REVIEW_OPERATION]);
	});

	it("archives a reward's photos under its title, or none for a missing reward or one without photos", async () => {
		const files: Pick<StoredFileAccess, "createDownloadUrl" | "createZipArchive"> = {
			createDownloadUrl: () => Promise.reject(NOT_USED),
			createZipArchive: (archived: readonly StoredFile[]): Readable => Readable.from(archived.map((file) => file.id)),
		};
		prisma.answer("reward.findFirst", { title: "Free coffee!", images: [{ file: storedFile({ id: FILE_ID }) }] }, null, { title: "Free coffee", images: [] });
		const delivery = new RewardImageDeliveryAdapter(session(), files);

		await expect(delivery.archive(PERSON, REWARD_ID)).resolves.toMatchObject({ fileName: "free-coffee-photos.zip", contentType: "application/zip" });
		await expect(delivery.archive(PERSON, REWARD_ID)).resolves.toBeNull();
		await expect(delivery.archive(PERSON, REWARD_ID)).resolves.toBeNull();
	});
});

describe("rewards' read sessions and legal reads", () => {
	it("reads as the actor, as the actor's own rows, across tenants for review, and published rows for the marketplace", async () => {
		const reads = session();

		await reads.read(PERSON, (db) => db.reward.count());
		await reads.readOwn(PERSON, (db) => db.reward.count());
		await reads.readAcrossTenants(PERSON, (db) => db.reward.count());
		await reads.readPublished(PERSON, (db) => db.reward.count());

		expect(scopes).toStrictEqual(["user", "user", REWARDS_ADMIN_REVIEW_OPERATION, MARKETPLACE_REWARDS_READ_OPERATION]);
	});

	it("tells checkout whether the customer accepted the terms and verified their phone", async () => {
		const legal = new PrismaLegalAcceptanceReadRepository(session());
		prisma
			.answer("rewardLegalAcceptance.findFirst", { termsVersion: "2026-01", privacyVersion: "2026-02" }, null, null)
			.answer("user.findUnique", { phone: "+60123456789", phoneVerifiedAt: BigInt(NOW) }, { phone: null, phoneVerifiedAt: null }, null);

		await expect(legal.checkoutStatus(PERSON, USER)).resolves.toStrictEqual({
			hasAcceptedLegal: true,
			termsVersion: "2026-01",
			privacyVersion: "2026-02",
			phone: "+60123456789",
			phoneVerified: true,
		});
		await expect(legal.checkoutStatus(PERSON, USER)).resolves.toStrictEqual({
			hasAcceptedLegal: false,
			termsVersion: null,
			privacyVersion: null,
			phone: null,
			phoneVerified: false,
		});
		await expect(legal.checkoutStatus(PERSON, USER)).resolves.toMatchObject({ phone: null, phoneVerified: false });
	});
});

describe("rewards' transactional adapters", () => {
	it("locks a write's images and refuses any that is not one of the tenant's READY reward images", async () => {
		const locked: string[][] = [];
		const bindable = (id: string, status: BindableFile["status"]): BindableFile => ({
			id,
			status,
			category: "REWARD_IMAGE",
			tenantId: TENANT_ID,
			uploadedById: USER,
			originalName: "kuih.webp",
			mimeType: "image/webp",
		});
		const references: FileReferencePort = {
			lockForBinding: (request): Promise<readonly BindableFile[]> => {
				locked.push([...request.fileIds]);
				return Promise.resolve([bindable(FILE_ID, "READY"), bindable(OTHER_FILE_ID, "SCANNING")]);
			},
		};
		const images = new RewardImageFilesAdapter(references);

		await images.lockUsable(TENANT_ID, []);
		await images.lockUsable(TENANT_ID, [FILE_ID, FILE_ID]);
		await expect(images.lockUsable(TENANT_ID, [FILE_ID, OTHER_FILE_ID])).rejects.toBeInstanceOf(RewardImagesInvalidError);
		expect(locked).toStrictEqual([
			[FILE_ID, FILE_ID],
			[FILE_ID, OTHER_FILE_ID],
		]);
	});

	it("counts the tenant's active stores and which requested ones are active", async () => {
		const stores = new PrismaTenantStoresAdapter(prisma.client);
		prisma.answer("location.count", 2).answer("location.findMany", [{ id: STORE }]);

		await expect(stores.factsFor(TENANT_ID, [])).resolves.toStrictEqual({ activeLocationCount: 2, activeRequestedLocationIds: [] });
		await expect(stores.factsFor(TENANT_ID, [STORE, STORE])).resolves.toStrictEqual({ activeLocationCount: 2, activeRequestedLocationIds: [STORE] });
		expect(prisma.argsOf("location.findMany")).toMatchObject([{ where: { id: { in: [STORE] } } }]);
	});

	it("reads a reward back in the command's transaction, appends audit rows and checks legal acceptance", async () => {
		prisma.answer("reward.findUniqueOrThrow", { ...buildRewardRow(), locationScopes: [] }).answer("rewardLegalAcceptance.findFirst", { id: "acceptance-1" }, null);

		await expect(new PrismaRewardViewAdapter(prisma.client, TEST_RESOLVE_PUBLIC_URL).getResponse(REWARD_ID)).resolves.toMatchObject({ title: "Free coffee" });
		await new PrismaRewardAuditWriter(prisma.client).append({ tenantId: TENANT_ID, actorUserId: USER, action: "REWARD_CREATED", metadata: { rewardId: REWARD_ID } });
		await expect(new PrismaLegalAcceptanceCheck(prisma.client).hasAccepted(USER)).resolves.toBe(true);
		await expect(new PrismaLegalAcceptanceCheck(prisma.client).hasAccepted(USER)).resolves.toBe(false);
		expect(prisma.argsOf("rewardAuditLog.createMany")).toStrictEqual([
			{ data: [{ tenantId: TENANT_ID, actorUserId: USER, action: "REWARD_CREATED", metadata: { rewardId: REWARD_ID } }] },
		]);
	});

	it("reads a live reward's redemption facts (open stores only), or none, and the offers of redeemed rewards", async () => {
		const facts = new PrismaRewardRedemptionFacts(prisma.client);
		const row = buildRewardRow();
		prisma
			.answer("reward.findFirst", { ...row, locationScopes: [{ locationId: STORE }] }, null)
			.answer("reward.findMany", [{ id: row.id, title: row.title, rewardType: "DISCOUNT", rewardValue: 10, freeItemName: null, freeItemSku: null }]);

		await expect(facts.factsFor(row.id)).resolves.toMatchObject({
			id: row.id,
			offer: { rewardType: "FREE_ITEM", freeItem: { name: "Coffee", sku: "BEV-COFFEE" } },
			locationIds: [STORE],
		});
		await expect(facts.factsFor(row.id)).resolves.toBeNull();
		await expect(facts.redeemedRewardsOf([])).resolves.toStrictEqual(new Map());
		await expect(facts.redeemedRewardsOf([row.id, row.id])).resolves.toStrictEqual(
			new Map([[row.id, { title: "Free coffee", offer: { rewardType: "DISCOUNT", rewardValue: 10, freeItem: null } }]]),
		);
	});

	it("stores a legal acceptance and counts a file's live reward uses", async () => {
		prisma.answer("rewardImage.count", 2);

		await new PrismaLegalAcceptanceRepository(prisma.client).add(LegalAcceptance.accept(USER, "2026-01", "2026-02", NOW));
		await expect(new RewardImageFileScopeFactory().create(prisma.client).rewardImages.countLiveUses(FILE_ID)).resolves.toBe(2);
		expect(prisma.argsOf("rewardLegalAcceptance.createMany")).toStrictEqual([
			{ data: [{ userId: USER, termsVersion: "2026-01", privacyVersion: "2026-02", acceptedAt: NOW }] },
		]);
	});
});

describe("rewards' personal data", () => {
	it("takes the person out of every offer's audience", async () => {
		prisma.answer("rewardAudienceMember.deleteMany", { count: 2 });

		await expect(
			rewardsEraser(prisma.transactions()).erase({ userId: USER, email: "ann@acme.test", actor: systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "erasure", null) }),
		).resolves.toBe(2);
	});
});
