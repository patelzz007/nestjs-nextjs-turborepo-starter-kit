// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { LoadTestRunDetailSchema, type LoadTestRun, type LoadTestRunDetail } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoadTestCompare, LoadTestDetail } from "@/contexts/operations/components/load-test-detail";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { loadTestRun, OPS_FIXTURE_NOW, SERVER_ID } from "@/testing/ops-fixtures";

interface AbortOptions {
	readonly onSuccess: () => void;
	readonly onError: (error: Error) => void;
}

interface RefetchOptions {
	readonly refetchInterval?: (query: { readonly state: { readonly data: { readonly data: LoadTestRunDetail } | undefined } }) => number | false;
}

interface DetailState {
	runs: Map<string, LoadTestRunDetail>;
	isError: boolean;
	abortFails: boolean;
	readonly aborted: object[];
	readonly intervals: (number | false)[];
}

const state = vi.hoisted((): DetailState => ({ runs: new Map<string, LoadTestRunDetail>(), isError: false, abortFails: false, aborted: [], intervals: [] }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			operations: {
				loadTest: {
					useQuery: (input: { readonly runId: string }, options: RefetchOptions): object => {
						const detail = state.runs.get(input.runId);
						const interval = options.refetchInterval?.({ state: { data: detail === undefined ? undefined : { data: detail } } });
						if (interval !== undefined) {
							state.intervals.push(interval);
						}
						return { data: detail === undefined ? undefined : { data: detail }, isError: state.isError };
					},
				},
				abortLoadTest: {
					useMutation: (options: AbortOptions): object => ({
						isPending: false,
						mutate: (input: object): void => {
							state.aborted.push(input);
							if (state.abortFails) {
								options.onError(new ApiError({ message: "Already stopped", error: "CONFLICT", statusCode: 409 }));
								return;
							}
							options.onSuccess();
						},
					}),
				},
			},
		},
	}),
}));

/** A run's detail: two seconds of traffic, four steps (two unmeasured, so the slowest-first sort meets a pair with no p95), and a server that reported or not. */
function detail(run: LoadTestRun, serverReported = true): LoadTestRunDetail {
	return LoadTestRunDetailSchema.parse({
		run,
		points: [
			{ second: 0, at: OPS_FIXTURE_NOW, virtualUsers: 10, requests: 90, failures: 0, p50Ms: 30, p95Ms: 120, p99Ms: 200 },
			{ second: 1, at: OPS_FIXTURE_NOW + 1000, virtualUsers: 20, requests: 100, failures: 2, p50Ms: null, p95Ms: null, p99Ms: null },
		],
		steps: [
			{ step: "browse", requests: 100, failures: 0, p50Ms: 20, p95Ms: 90, p99Ms: 150 },
			{ step: "claim", requests: 90, failures: 2, p50Ms: 50, p95Ms: 210, p99Ms: 300 },
			{ step: "session", requests: 0, failures: 0, p50Ms: null, p95Ms: null, p99Ms: null },
			{ step: "logout", requests: 0, failures: 0, p50Ms: null, p95Ms: null, p99Ms: null },
		],
		servers: [{ serverId: SERVER_ID, name: "web-01", points: serverReported ? [{ at: OPS_FIXTURE_NOW, cpuPercent: 60, memoryPercent: 40 }] : [] }],
	});
}

const PASSED = loadTestRun();
const RUNNING = loadTestRun({ id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2c03", name: "Spike now", status: "RUNNING", finishedAt: null });

beforeEach((): void => {
	state.runs = new Map([
		[PASSED.id, detail(PASSED)],
		[RUNNING.id, detail(RUNNING, false)],
	]);
	state.isError = false;
	state.abortFails = false;
	state.aborted.length = 0;
	state.intervals.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("LoadTestDetail", () => {
	installJsdomUiShims();

	it("says it is loading, or that the run could not be loaded", () => {
		render(<LoadTestDetail runId="0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2cff" />, { wrapper: ClientTestProviders });
		expect(screen.getByText("Loading…")).toBeTruthy();
		cleanup();

		state.isError = true;
		render(<LoadTestDetail runId="0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2cff" />, { wrapper: ClientTestProviders });
		expect(screen.getByText("This load test could not be loaded.")).toBeTruthy();
	});

	it("shows a finished run's verdict, figures, charts and slowest steps, and stops polling", () => {
		render(<LoadTestDetail runId={PASSED.id} />, { wrapper: ClientTestProviders });

		expect(screen.getByRole("heading", { level: 1, name: "Marketplace before the release" })).toBeTruthy();
		expect(screen.getByText("Passed")).toBeTruthy();
		expect(screen.getByText("CPU and memory by minute, over the same window.")).toBeTruthy();
		const [, firstStep] = within(screen.getByRole("table")).getAllByRole("row");
		expect(firstStep?.textContent).toContain("claim");
		expect(screen.queryByRole("button", { name: "Abort" })).toBeNull();
		expect(state.intervals.at(-1)).toBe(false);
	});

	it("polls a live run every second, says why it stopped itself, and aborts it", () => {
		const stopping = vi.spyOn(toastMessage, "success");
		render(<LoadTestDetail runId={RUNNING.id} />, { wrapper: ClientTestProviders });

		expect(state.intervals.at(-1)).toBe(1_000);
		expect(screen.getByText(/^Live\. It stops itself/u)).toBeTruthy();
		expect(screen.getByText("No server reported during this run.")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Abort" }));

		expect(state.aborted).toEqual([{ runId: RUNNING.id }]);
		expect(stopping).toHaveBeenCalledWith({ title: "Stopping the load test" });
	});

	it("says why an abort failed, and why a run stopped or broke", () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.abortFails = true;
		state.runs.set(
			RUNNING.id,
			detail(loadTestRun({ ...RUNNING, abortReason: "Errors above 20% for 30 seconds", error: "Runner lost", totalRequests: null, failedRequests: null, peakRps: null })),
		);
		render(<LoadTestDetail runId={RUNNING.id} />, { wrapper: ClientTestProviders });

		expect(screen.getByText("Errors above 20% for 30 seconds")).toBeTruthy();
		expect(screen.getByText("Runner lost")).toBeTruthy();
		// A run already stopping cannot be aborted again.
		expect(screen.getByRole("button", { name: "Abort" }).hasAttribute("disabled")).toBe(true);

		state.runs.set(RUNNING.id, detail(RUNNING));
		cleanup();
		render(<LoadTestDetail runId={RUNNING.id} />, { wrapper: ClientTestProviders });
		fireEvent.click(screen.getByRole("button", { name: "Abort" }));
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not abort" }));
	});

	it("starts polling a queued run", () => {
		state.runs.set(RUNNING.id, detail(loadTestRun({ ...RUNNING, status: "QUEUED", startedAt: null })));
		render(<LoadTestDetail runId={RUNNING.id} />, { wrapper: ClientTestProviders });

		expect(state.intervals.at(-1)).toBe(1_000);
	});
});

describe("LoadTestCompare", () => {
	installJsdomUiShims();

	it("shows two runs side by side, each loading on its own", () => {
		render(<LoadTestCompare leftId={PASSED.id} rightId="0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2cff" />, { wrapper: ClientTestProviders });

		expect(screen.getByRole("heading", { level: 1, name: "Compare load tests" })).toBeTruthy();
		expect(screen.getByText("Marketplace before the release")).toBeTruthy();
		expect(screen.getByText("Loading…")).toBeTruthy();
	});
});
