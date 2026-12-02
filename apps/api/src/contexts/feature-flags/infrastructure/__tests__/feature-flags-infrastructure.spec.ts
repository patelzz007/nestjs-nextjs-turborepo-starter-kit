import { epochMs, QUEUE_NAMES } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { localAppCache } from "../../../../../e2e/support/local-app-cache";
import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import type { PlatformOutboxService } from "../../../../platform/infrastructure/outbox/platform-outbox.service";
import type { MaintenanceSchedulerQueue } from "../../../../platform/infrastructure/jobs/maintenance-scheduler";
import type { MaintenanceSchedulerRegistry } from "../../../../platform/infrastructure/jobs/maintenance-scheduler.registry";
import type { CatalogVersionSignal, FlagCatalogLoader } from "../../application/ports/flag-catalog.port";
import { EMPTY_FLAG_CATALOG, type FlagCatalog } from "../../domain/catalog/flag-catalog";
import { CachedFlagCatalogSource } from "../cache/cached-flag-catalog.source";
import { OutboxExposureRecorder } from "../exposures/outbox-exposure.recorder";
import { PrismaFlagCatalogLoader } from "../persistence/prisma-flag-catalog.loader";
import { PrismaFlagMaintenanceStore } from "../persistence/prisma-flag-maintenance.store";
import { FeatureFlagsPersonalDataExporter, featureFlagsEraser } from "../personal-data/feature-flags-personal-data";
import { FeatureFlagsMaintenanceScheduler } from "../queue/feature-flags-maintenance.scheduler";
import { RedisCatalogVersionSignal } from "../signals/redis-catalog-version.signal";

const USER = "11111111-1111-4111-8111-111111111111";
const STORE = "22222222-2222-4222-8222-222222222222";
const TENANT = "33333333-3333-4333-8333-333333333333";
const RULE = "44444444-4444-4444-8444-444444444444";
const NOW = 1_800_000_000_000;
const LATER = 1_800_000_060_000;
/** A catalogue version a change raised it to. */
const VERSION = 7;
const PERSON: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const FLAG_CONTENT = { kind: "FLAG", rules: [{ id: RULE, name: "Everyone", conditions: [], rollout: { kind: "FIXED", percentage: 100 } }] };
const SCHEDULED_CONTENT = {
	kind: "FLAG",
	rules: [
		{
			id: RULE,
			name: "Ramp",
			conditions: [],
			rollout: {
				kind: "SCHEDULED",
				steps: [
					{ at: NOW, percentage: 10 },
					{ at: LATER, percentage: 50 },
				],
			},
		},
	],
};
const CONFIG_CONTENT = { kind: "CONFIG", values: [{ name: "bold", value: { emphasis: "bold" } }], rules: [] };

describe("PrismaFlagCatalogLoader", () => {
	it("loads the catalogue, skipping rows that name keys the code no longer declares", async () => {
		const prisma = new RecordingPrisma();
		prisma
			.answer("featureFlagCatalogVersion.findUnique", { version: VERSION })
			.answer("featureFlagKillSwitch.findMany", [{ key: "till-redemption" }, { key: "retired-flag" }])
			.answer("flagRevision.findMany", [
				{ kind: "FLAG", key: "till-redemption", number: 2, content: FLAG_CONTENT },
				{ kind: "FLAG", key: "retired-flag", number: 1, content: FLAG_CONTENT },
				{ kind: "CONFIG", key: "reward-claim-cta", number: 3, content: CONFIG_CONTENT },
				{ kind: "CONFIG", key: "retired-config", number: 1, content: CONFIG_CONTENT },
			])
			.answer("featureFlagOverride.findMany", [
				{ key: "till-redemption", unit: "USER", userId: USER, locationId: null, tenantId: null, isOn: true },
				{ key: "till-redemption", unit: "LOCATION", userId: null, locationId: STORE, tenantId: null, isOn: false },
				{ key: "till-redemption", unit: "TENANT", userId: null, locationId: null, tenantId: TENANT, isOn: true },
				{ key: "till-redemption", unit: "TENANT", userId: null, locationId: null, tenantId: null, isOn: true },
				{ key: "retired-flag", unit: "USER", userId: USER, locationId: null, tenantId: null, isOn: true },
			])
			.answer("flagGroup.findMany", [
				{ key: "beta", kind: "LIST", unit: "USER", conditions: null, members: [{ subjectId: USER }] },
				{ key: "staff", kind: "CONDITIONS", unit: null, conditions: [{ attribute: "PLATFORM_STAFF", is: true }], members: [] },
			])
			.answer("experiment.findMany", [
				{ id: "exp-1", configKey: "reward-claim-cta", salt: "s", trafficPercentage: 50, variants: [{ valueName: "bold", allocation: 100 }] },
				{ id: "exp-2", configKey: "retired-config", salt: "s", trafficPercentage: 50, variants: [] },
			]);

		const catalog = await new PrismaFlagCatalogLoader(prisma.transactions()).load();

		expect(catalog).toMatchObject({
			version: VERSION,
			killSwitches: ["till-redemption"],
			flagRevisions: [{ key: "till-redemption", number: 2 }],
			configRevisions: [{ key: "reward-claim-cta", number: 3 }],
			overrides: [
				{ unit: "USER", subjectId: USER, on: true },
				{ unit: "LOCATION", subjectId: STORE, on: false },
				{ unit: "TENANT", subjectId: TENANT, on: true },
			],
			groups: [
				{ key: "beta", kind: "LIST", members: [USER] },
				{ key: "staff", kind: "CONDITIONS" },
			],
			experiments: [{ id: "exp-1", configKey: "reward-claim-cta" }],
		});
		expect(catalog.overrides).toHaveLength(3);
	});

	it("reads version 0 before any change", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("featureFlagCatalogVersion.findUnique", null);
		for (const table of ["featureFlagKillSwitch", "flagRevision", "featureFlagOverride", "flagGroup", "experiment"]) {
			prisma.answer(`${table}.findMany`, []);
		}

		await expect(new PrismaFlagCatalogLoader(prisma.transactions()).load()).resolves.toStrictEqual(EMPTY_FLAG_CATALOG);
	});
});

describe("CachedFlagCatalogSource", () => {
	it("loads once, indexes each loaded catalogue once, and drops the copy and announces the version after a change", async () => {
		const loads: FlagCatalog[] = [EMPTY_FLAG_CATALOG, { ...EMPTY_FLAG_CATALOG, version: VERSION }];
		const loader: FlagCatalogLoader = { load: (): Promise<FlagCatalog> => Promise.resolve(loads.shift() ?? EMPTY_FLAG_CATALOG) };
		const published: number[] = [];
		const signal: CatalogVersionSignal = {
			publish: (version: number): Promise<void> => {
				published.push(version);
				return Promise.resolve();
			},
			subscribe: (): (() => void) => (): void => undefined,
		};
		const source = new CachedFlagCatalogSource(localAppCache(), loader, signal);

		const first = await source.current();
		await expect(source.current()).resolves.toBe(first);
		await source.changed(VERSION);
		const second = await source.current();

		expect(second).not.toBe(first);
		expect(published).toStrictEqual([VERSION]);
	});
});

describe("OutboxExposureRecorder", () => {
	it("records a batch as telemetry, and only logs a batch the outbox refused", async () => {
		const results = [{ recorded: false, error: "outbox down" }, { recorded: true }];
		const types: string[] = [];
		const outbox: Pick<PlatformOutboxService, "recordTelemetry"> = {
			recordTelemetry: (event) => {
				types.push(event.type);
				const [next] = results.splice(0, 1);
				return Promise.resolve(next?.recorded === true ? { recorded: true, eventId: "0193f2c4-0000-7000-8000-000000000001" } : { recorded: false, error: next?.error ?? "" });
			},
		};
		const recorder = new OutboxExposureRecorder(outbox);
		const batch = {
			app: "api",
			exposures: [{ kind: "FLAG", key: "till-redemption", on: true, source: "RULE", revision: 1, ruleId: null, at: epochMs(NOW), subjectUnit: "LOCATION", subjectId: STORE }],
		} satisfies Parameters<OutboxExposureRecorder["record"]>[0];

		await expect(recorder.record(batch)).resolves.toBeUndefined();
		await expect(recorder.record(batch)).resolves.toBeUndefined();
		expect(types).toStrictEqual(["feature_flag.exposure", "feature_flag.exposure"]);
	});
});

describe("PrismaFlagMaintenanceStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaFlagMaintenanceStore(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("expires pending revisions past their week", async () => {
		prisma.answer("flagRevision.updateMany", { count: 2 });

		await expect(store.expirePending(NOW)).resolves.toBe(2);
		expect(prisma.argsOf("flagRevision.updateMany")).toStrictEqual([
			{ where: { status: "PENDING", expiresAt: { lte: BigInt(NOW) } }, data: { status: "EXPIRED", decidedAt: BigInt(NOW) } },
		]);
	});

	it("raises the version only when a live scheduled rollout reached a step in the window", async () => {
		prisma.answer("flagRevision.findMany", [{ content: FLAG_CONTENT }, { content: SCHEDULED_CONTENT }]).answer("featureFlagCatalogVersion.upsert", { version: VERSION });

		await expect(store.bumpForStepsBetween(NOW, LATER)).resolves.toBe(VERSION);
		await expect(store.bumpForStepsBetween(LATER, LATER + 1)).resolves.toBeNull();
		await expect(store.bumpForStepsBetween(NOW - 1, NOW - 1)).resolves.toBeNull();
	});
});

describe("RedisCatalogVersionSignal", () => {
	it("delivers a published version to this process's listeners until they unsubscribe", async () => {
		const signal = new RedisCatalogVersionSignal(createTestTypedConfig(), null, null);
		const heard: number[] = [];
		await signal.onModuleInit();
		const unsubscribe = signal.subscribe((version: number): void => {
			heard.push(version);
		});

		await signal.publish(VERSION);
		unsubscribe();
		await signal.publish(VERSION + 1);
		await signal.onModuleDestroy();

		expect(heard).toStrictEqual([VERSION]);
	});
});

describe("FeatureFlagsMaintenanceScheduler", () => {
	it("registers the every-minute maintenance job on its queue", () => {
		const added: string[] = [];
		const schedulers: Pick<MaintenanceSchedulerRegistry, "add"> = {
			add: (_queue, definition): void => {
				added.push(`${definition.queueName}:${definition.schedulerId}`);
			},
		};

		const notScheduledHere = new Error("the registry schedules it after boot, not this module");
		const queue: MaintenanceSchedulerQueue = {
			getJobSchedulers: () => Promise.reject(notScheduledHere),
			removeJobScheduler: () => Promise.reject(notScheduledHere),
			getJobs: () => Promise.reject(notScheduledHere),
			upsertJobScheduler: () => Promise.reject(notScheduledHere),
		};

		new FeatureFlagsMaintenanceScheduler(schedulers, queue).onModuleInit();

		expect(added).toStrictEqual([`${QUEUE_NAMES.featureFlagsMaintenance}:feature-flags-maintenance`]);
	});
});

describe("feature flags' personal data", () => {
	it("exports the person's overrides, group memberships, exposures and metric events", async () => {
		const prisma = new RecordingPrisma();
		prisma
			.answer("featureFlagOverride.findMany", [{ key: "till-redemption" }])
			.answer("flagGroupMember.findMany", [{ group: { key: "beta" } }])
			.answer("featureFlagExposure.findMany", [{ key: "till-redemption" }, { key: "customer-tiers" }])
			.answer("experimentMetricEvent.findMany", []);

		await expect(new FeatureFlagsPersonalDataExporter(prisma.transactions()).export({ actor: PERSON, userId: USER })).resolves.toMatchObject({ records: 4 });
	});

	it("erases them", async () => {
		const prisma = new RecordingPrisma();
		for (const table of ["featureFlagOverride", "flagGroupMember", "featureFlagExposure", "experimentMetricEvent"]) {
			prisma.answer(`${table}.deleteMany`, { count: 1 });
		}

		await expect(
			featureFlagsEraser(prisma.transactions()).erase({ userId: USER, email: "ann@acme.test", actor: systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "erasure", null) }),
		).resolves.toBe(4);
	});
});
