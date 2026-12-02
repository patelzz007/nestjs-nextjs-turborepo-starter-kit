import { Prisma } from "@prisma/client";
import { CreateExperimentSchema, epochMs, UpdateExperimentSchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import { PrismaExperimentStore } from "../prisma-experiment.store";

const USER = "11111111-1111-4111-8111-111111111111";
const EXPERIMENT = "22222222-2222-4222-8222-222222222222";
const NOW = 1_800_000_000_000;
const LATER = 1_800_000_060_000;
/** A catalogue version a start or stop raised it to. */
const VERSION = 5;
const ADMIN: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: true,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const PLAN = {
	name: "Bold claim button",
	hypothesis: "A bolder button gets more claims",
	trafficPercentage: 50,
	variants: [
		{ valueName: "standard", allocation: 50 },
		{ valueName: "bold", allocation: 50 },
	],
	controlValueName: "standard",
	primaryMetric: "reward-claims",
	guardrailMetrics: ["sign-ins"],
	reason: "Testing the claim button emphasis",
};
const ROW = {
	id: EXPERIMENT,
	key: "bold-claim",
	configKey: "reward-claim-cta",
	status: "DRAFT",
	...PLAN,
	salt: "salt",
	plannedEndAt: null,
	startedAt: null,
	stoppedAt: null,
	conclusion: null,
	createdBy: USER,
	updatedAt: BigInt(NOW),
};
const STOPPED_ROW = { ...ROW, status: "STOPPED", plannedEndAt: BigInt(LATER), startedAt: BigInt(NOW), stoppedAt: BigInt(LATER), conclusion: "Bold wins", createdBy: null };

function uniqueViolationOn(index: string): Prisma.PrismaClientKnownRequestError {
	return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
		code: "P2002",
		clientVersion: "test",
		meta: { driverAdapterError: { cause: { constraint: { index } } } },
	});
}

describe("PrismaExperimentStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaExperimentStore(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("lists experiments with their planners' names, and finds one or none", async () => {
		prisma
			.answer("experiment.findMany", [ROW, STOPPED_ROW])
			.answer("user.findMany", [{ id: USER, fullName: "Ann Lee" }], [])
			.answer("experiment.findFirst", ROW, null);

		await expect(store.list(ADMIN)).resolves.toMatchObject([
			{ id: EXPERIMENT, rolloutUnit: "USER", createdByName: "Ann Lee", plannedEndAt: null },
			{ status: "STOPPED", createdByName: null, plannedEndAt: LATER, startedAt: NOW, stoppedAt: LATER },
		]);
		await expect(store.find(ADMIN, EXPERIMENT)).resolves.toMatchObject({ createdByName: null });
		await expect(store.find(ADMIN, EXPERIMENT)).resolves.toBeNull();
	});

	it("reads results with the latest computation time, or none yet", async () => {
		const result = { metric: "reward-claims", valueName: "bold", subjects: 10, mean: 0.5, delta: 0.1, ciLow: 0, ciHigh: 0.2, significant: false };
		prisma.answer(
			"experimentResult.findMany",
			[
				{ ...result, computedAt: BigInt(NOW) },
				{ ...result, valueName: "standard", computedAt: BigInt(LATER) },
			],
			[],
		);

		await expect(store.results(ADMIN, EXPERIMENT)).resolves.toMatchObject({
			experimentId: EXPERIMENT,
			computedAt: LATER,
			results: [{ valueName: "bold" }, { valueName: "standard" }],
		});
		await expect(store.results(ADMIN, EXPERIMENT)).resolves.toStrictEqual({ experimentId: EXPERIMENT, computedAt: null, results: [] });
	});

	it("plans a draft once per key, with or without a planned end", async () => {
		prisma.answer("experiment.count", 0, 0, 1).answer("experiment.create", ROW).answer("user.findMany", []);
		const input = CreateExperimentSchema.parse({ key: "bold-claim", configKey: "reward-claim-cta", ...PLAN, plannedEndAt: null });

		await expect(store.create(ADMIN, input, "salt")).resolves.toMatchObject({ value: { id: EXPERIMENT }, version: null });
		await store.create(ADMIN, { ...input, plannedEndAt: epochMs(LATER) }, "salt");
		await expect(store.create(ADMIN, input, "salt")).resolves.toBeNull();
		expect(prisma.argsOf("experiment.create")).toMatchObject([{ data: { status: "DRAFT", plannedEndAt: null } }, { data: { plannedEndAt: BigInt(LATER) } }]);
	});

	it("answers a key another planner took at the same moment as taken, and rethrows anything else", async () => {
		const input = CreateExperimentSchema.parse({ key: "bold-claim", configKey: "reward-claim-cta", ...PLAN, plannedEndAt: null });
		prisma.answer("experiment.count", 0).rejectWith("experiment.create", uniqueViolationOn("Experiment_key_key"));

		await expect(store.create(ADMIN, input, "salt")).resolves.toBeNull();
		prisma.rejectWith("experiment.create", new Error("connection lost"));
		await expect(store.create(ADMIN, input, "salt")).rejects.toThrow("connection lost");
	});

	it("changes a draft's plan, and refuses a missing or running one", async () => {
		prisma
			.answer("experiment.findFirst", { status: "DRAFT" }, { status: "DRAFT" }, null, { status: "RUNNING" })
			.answer("experiment.findUniqueOrThrow", ROW)
			.answer("user.findMany", []);
		const plan = UpdateExperimentSchema.parse({ ...PLAN, plannedEndAt: null });

		await expect(store.update(ADMIN, EXPERIMENT, plan)).resolves.toMatchObject({ kind: "WRITTEN", written: { version: null } });
		await store.update(ADMIN, EXPERIMENT, { ...plan, plannedEndAt: epochMs(LATER) });
		await expect(store.update(ADMIN, EXPERIMENT, plan)).resolves.toStrictEqual({ kind: "NOT_FOUND" });
		await expect(store.update(ADMIN, EXPERIMENT, plan)).resolves.toStrictEqual({ kind: "WRONG_STATE", status: "RUNNING" });
		expect(prisma.argsOf("experiment.update")).toMatchObject([{ data: { plannedEndAt: null } }, { data: { plannedEndAt: BigInt(LATER) } }]);
	});

	it("starts a draft and stops a running one, raising the version each time", async () => {
		prisma
			.answer("experiment.findFirst", { status: "DRAFT" }, { status: "RUNNING" })
			.answer("experiment.findUniqueOrThrow", ROW)
			.answer("user.findMany", [])
			.answer("featureFlagCatalogVersion.upsert", { version: VERSION });

		await expect(store.start(ADMIN, EXPERIMENT, PLAN.reason, NOW)).resolves.toMatchObject({ kind: "WRITTEN", written: { version: VERSION } });
		await expect(store.stop(ADMIN, EXPERIMENT, PLAN.reason, "Bold wins", LATER)).resolves.toMatchObject({ kind: "WRITTEN" });
		expect(prisma.argsOf("experiment.update")).toMatchObject([
			{ data: { status: "RUNNING", startedAt: BigInt(NOW) } },
			{ data: { status: "STOPPED", stoppedAt: BigInt(LATER) } },
		]);
	});

	it("answers a config another running experiment already holds as busy, and rethrows anything else", async () => {
		prisma.answer("experiment.findFirst", { status: "DRAFT" }).rejectWith("experiment.update", uniqueViolationOn("Experiment_configKey_key"));

		await expect(store.start(ADMIN, EXPERIMENT, PLAN.reason, NOW)).resolves.toStrictEqual({ kind: "CONFIG_BUSY" });
		prisma.rejectWith("experiment.update", new Error("connection lost"));
		await expect(store.start(ADMIN, EXPERIMENT, PLAN.reason, NOW)).rejects.toThrow("connection lost");
	});
});
