import { LOAD_TEST_DEFAULT_CAPS, type LoadTestJob, type LoadTestOutcome } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { LoadTestNotFoundError, LoadTestNotRunningError, LoadTestPurgeBlockedError } from "../../domain/errors/operations.errors";
import { AbortLoadTestCommand, PurgeLoadTestDataCommand, UpdateLoadTestCapsCommand } from "../commands/load-tests/load-test.commands";
import { AbortLoadTestHandler, loadTestStopKey, PurgeLoadTestDataHandler, UpdateLoadTestCapsHandler } from "../commands/load-tests/load-test.handlers";
import type { LoadTestQueuePort } from "../ports/load-test.ports";
import type { LoadTestRunOutcome, LoadTestRunRecord } from "../ports/operations-repositories.port";
import { LoadTestRecorder } from "../services/load-test-recorder";
import { FakeClock, FakeLiveStore, serverRecord, superAdminActor } from "./fakes/operations.fakes";
import { loadTestPoint, loadTestRunRecord, MemoryLoadTests, OperationsStore, serverLiveSample } from "./fakes/operations-store.fakes";

const NOW = Date.UTC(2026, 10, 1, 2, 5);
const RUN_ID = loadTestRunRecord().id;
const NO_TOTALS = { requests: 0, failures: 0, p50Ms: null, p95Ms: null, p99Ms: null, peakRps: null };

class FakeLoadTestQueue implements LoadTestQueuePort {
	public readonly available = true;
	public readonly removed: string[] = [];

	public constructor(private readonly stillWaiting: boolean) {}

	public enqueue(_job: LoadTestJob): Promise<void> {
		return Promise.resolve();
	}

	public removeWaiting(runId: string): Promise<boolean> {
		this.removed.push(runId);
		return Promise.resolve(this.stillWaiting);
	}
}

/** Runs that can no longer be read once finished (the re-read after an abort finds nothing). */
class VanishingLoadTests extends MemoryLoadTests {
	private gone = false;

	public override async finish(runId: string, outcome: LoadTestRunOutcome): Promise<void> {
		await super.finish(runId, outcome);
		this.gone = true;
	}

	public override find(runId: string): Promise<LoadTestRunRecord | null> {
		return this.gone ? Promise.resolve(null) : super.find(runId);
	}
}

function abortHandler(store: OperationsStore, queue: FakeLoadTestQueue, live: FakeLiveStore = new FakeLiveStore()): AbortLoadTestHandler {
	return new AbortLoadTestHandler(store, queue, live, new FakeClock(NOW));
}

describe("AbortLoadTestHandler", () => {
	it("tells a running run to stop, leaving its end to the runner", async () => {
		const store = new OperationsStore();
		store.loadTests.seed(loadTestRunRecord({ status: "RUNNING" }));
		const queue = new FakeLoadTestQueue(false);
		const live = new FakeLiveStore();

		const run = await abortHandler(store, queue, live).execute(new AbortLoadTestCommand(superAdminActor(), RUN_ID));

		expect(run.abortReason).toBe("Aborted by an operator");
		expect(live.stopped.has(loadTestStopKey(RUN_ID))).toBe(true);
		expect(queue.removed).toEqual([]);
		expect(store.loadTests.finished).toEqual([]);
	});

	it("takes a queued run off the queue and ends it at once", async () => {
		const store = new OperationsStore();
		store.loadTests.seed(loadTestRunRecord({ status: "QUEUED", startedAt: null }));

		const run = await abortHandler(store, new FakeLoadTestQueue(true)).execute(new AbortLoadTestCommand(superAdminActor(), RUN_ID));

		expect(run.status).toBe("ABORTED");
		expect(store.loadTests.finished).toEqual([
			{ runId: RUN_ID, outcome: { status: "ABORTED", at: NOW, abortReason: "Aborted by an operator before it started", error: null, totals: NO_TOTALS } },
		]);
	});

	it("leaves a queued run the runner already picked up to the runner", async () => {
		const store = new OperationsStore();
		store.loadTests.seed(loadTestRunRecord({ status: "QUEUED", startedAt: null }));

		await abortHandler(store, new FakeLoadTestQueue(false)).execute(new AbortLoadTestCommand(superAdminActor(), RUN_ID));

		expect(store.loadTests.finished).toEqual([]);
	});

	it("answers with the abort it recorded when the run can no longer be read back", async () => {
		const store = new OperationsStore({ loadTests: new VanishingLoadTests() });
		store.loadTests.seed(loadTestRunRecord({ status: "QUEUED", startedAt: null }));

		const run = await abortHandler(store, new FakeLoadTestQueue(true)).execute(new AbortLoadTestCommand(superAdminActor(), RUN_ID));

		expect(run).toMatchObject({ id: RUN_ID, status: "QUEUED", abortReason: "Aborted by an operator" });
	});

	it("refuses an unknown run and one that already ended", async () => {
		const store = new OperationsStore();
		const handler = abortHandler(store, new FakeLoadTestQueue(false));
		await expect(handler.execute(new AbortLoadTestCommand(superAdminActor(), RUN_ID))).rejects.toBeInstanceOf(LoadTestNotFoundError);

		store.loadTests.seed(loadTestRunRecord({ status: "PASSED" }));
		await expect(handler.execute(new AbortLoadTestCommand(superAdminActor(), RUN_ID))).rejects.toBeInstanceOf(LoadTestNotRunningError);
	});
});

describe("UpdateLoadTestCapsHandler", () => {
	it("saves the caps and answers with them", async () => {
		const store = new OperationsStore();
		const caps = { ...LOAD_TEST_DEFAULT_CAPS, maxVirtualUsers: 50 };

		expect(await new UpdateLoadTestCapsHandler(store).execute(new UpdateLoadTestCapsCommand(superAdminActor(), caps))).toEqual(caps);
		expect(store.settings.settings.loadTestCaps).toEqual(caps);
	});
});

describe("PurgeLoadTestDataHandler", () => {
	it("purges what load tests created, and refuses while a run is queued or running", async () => {
		const store = new OperationsStore();
		const purge = new PurgeLoadTestDataHandler(store);

		expect(await purge.execute(new PurgeLoadTestDataCommand(superAdminActor()))).toEqual({ deletedRows: 3, tables: [{ table: "Claim", rows: 3 }] });

		store.loadTests.seed(loadTestRunRecord({ status: "RUNNING" }));
		await expect(purge.execute(new PurgeLoadTestDataCommand(superAdminActor()))).rejects.toBeInstanceOf(LoadTestPurgeBlockedError);
		expect(store.purge.purges).toBe(1);
	});
});

function recorder(store: OperationsStore, live: FakeLiveStore = new FakeLiveStore()): LoadTestRecorder {
	return new LoadTestRecorder(store, live, new FakeClock(NOW), superAdminActor());
}

function outcome(overrides: Partial<LoadTestOutcome> = {}): LoadTestOutcome {
	return { status: "COMPLETED", abortReason: null, error: null, points: [loadTestPoint(0)], steps: [], totals: { ...NO_TOTALS, requests: 100, p95Ms: 80 }, ...overrides };
}

describe("LoadTestRecorder", () => {
	it("marks a run running when the runner starts it", async () => {
		const store = new OperationsStore();

		await recorder(store).started(RUN_ID);

		expect(store.loadTests.started).toEqual([RUN_ID]);
	});

	it("stores each report's seconds and steps, and an empty report changes nothing else", async () => {
		const store = new OperationsStore();

		await recorder(store).progress(RUN_ID, { points: [], steps: [] });

		expect(store.loadTests.progress).toEqual([{ runId: RUN_ID, seconds: 0, steps: 0 }]);
		expect(store.loadTests.aborts).toEqual([]);
	});

	it("stops a run whose server stayed above the CPU limit for a minute, once", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		store.servers.seed(serverRecord({ id: "11111111-1111-4111-8111-111111111111", name: "web-01" }), "hash-1");
		store.servers.seed(serverRecord({ id: "22222222-2222-4222-8222-222222222222", name: "web-02" }), "hash-2");
		store.servers.seed(serverRecord({ id: "33333333-3333-4333-8333-333333333333", name: "web-03" }), "hash-3");
		await live.putServerLive("11111111-1111-4111-8111-111111111111", serverLiveSample({ cpuPercent: 99 }));
		await live.putServerLive("22222222-2222-4222-8222-222222222222", serverLiveSample({ cpuPercent: 20 }));
		const watch = recorder(store, live);

		await watch.progress(RUN_ID, { points: [loadTestPoint(0)], steps: [] });
		await watch.progress(RUN_ID, { points: [loadTestPoint(30)], steps: [] });
		expect(store.loadTests.aborts).toEqual([]);

		await watch.progress(RUN_ID, { points: [loadTestPoint(60)], steps: [] });
		await watch.progress(RUN_ID, { points: [loadTestPoint(61)], steps: [] });

		expect(store.loadTests.aborts).toEqual([{ runId: RUN_ID, reason: "Stopped automatically: web-01 stayed above 95% CPU for 60 seconds" }]);
		expect(live.stopped.has(loadTestStopKey(RUN_ID))).toBe(true);
	});

	it("forgets a server's hot streak once it cools down", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		store.servers.seed(serverRecord(), "hash-1");
		const watch = recorder(store, live);

		await live.putServerLive(serverRecord().id, serverLiveSample({ cpuPercent: 99 }));
		await watch.progress(RUN_ID, { points: [loadTestPoint(0)], steps: [] });
		await live.putServerLive(serverRecord().id, serverLiveSample({ cpuPercent: 10 }));
		await watch.progress(RUN_ID, { points: [loadTestPoint(30)], steps: [] });
		await live.putServerLive(serverRecord().id, serverLiveSample({ cpuPercent: 99 }));
		await watch.progress(RUN_ID, { points: [loadTestPoint(60)], steps: [] });

		expect(store.loadTests.aborts).toEqual([]);
	});

	it("stops a run whose errors stayed above half its requests for thirty seconds", async () => {
		const store = new OperationsStore();
		const failing = Array.from({ length: 30 }, (_unused, second: number) => loadTestPoint(second, { requests: 10, failures: 9 }));

		await recorder(store).progress(RUN_ID, { points: failing, steps: [] });

		expect(store.loadTests.aborts.map((abort) => abort.reason)).toEqual(["Stopped automatically: Errors stayed above 50% for 30 seconds"]);
	});

	it("records the verdict of a completed run against its thresholds", async () => {
		const store = new OperationsStore();
		store.loadTests.seed(loadTestRunRecord({ id: "pass", thresholdP95Ms: 500 }));
		store.loadTests.seed(loadTestRunRecord({ id: "fail", thresholdP95Ms: 50 }));

		await recorder(store).finished("pass", outcome());
		await recorder(store).finished("fail", outcome());

		expect(store.loadTests.finished.map((entry) => [entry.runId, entry.outcome.status])).toEqual([
			["pass", "PASSED"],
			["fail", "FAILED"],
		]);
	});

	it("records an aborted run with the runner's reason, or the operator's when the runner gave none", async () => {
		const store = new OperationsStore();
		store.loadTests.seed(loadTestRunRecord({ id: "by-runner" }));
		store.loadTests.seed(loadTestRunRecord({ id: "by-operator", abortReason: "Aborted by an operator" }));

		await recorder(store).finished("by-runner", outcome({ status: "ABORTED", abortReason: "Errors stayed high" }));
		await recorder(store).finished("by-operator", outcome({ status: "ABORTED" }));

		expect(store.loadTests.finished.map((entry) => [entry.outcome.status, entry.outcome.abortReason])).toEqual([
			["ABORTED", "Errors stayed high"],
			["ABORTED", "Aborted by an operator"],
		]);
	});

	it("records a run the runner errored, and ignores the outcome of a run that is gone", async () => {
		const store = new OperationsStore();
		store.loadTests.seed(loadTestRunRecord());

		await recorder(store).finished(RUN_ID, outcome({ status: "ERROR", error: "the runner crashed" }));
		await recorder(store).finished("gone", outcome());

		expect(store.loadTests.finished).toEqual([
			{ runId: RUN_ID, outcome: { status: "ERROR", at: NOW, abortReason: null, error: "the runner crashed", totals: outcome().totals } },
		]);
		expect(store.loadTests.progress.map((entry) => entry.runId)).toEqual([RUN_ID, "gone"]);
	});

	it("ends a run whose runner failed outright as an error with no totals", async () => {
		const store = new OperationsStore();

		await recorder(store).failed(RUN_ID, "job stalled");

		expect(store.loadTests.finished).toEqual([{ runId: RUN_ID, outcome: { status: "ERROR", at: NOW, abortReason: null, error: "job stalled", totals: NO_TOTALS } }]);
	});
});
