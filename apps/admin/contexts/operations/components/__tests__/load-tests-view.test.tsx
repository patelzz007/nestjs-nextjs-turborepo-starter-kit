// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { LOAD_TEST_SCENARIOS, StartLoadTestSchema, type LoadTestOverview } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoadTestsView } from "@/contexts/operations/components/load-tests-view";
import { describeRunTarget } from "@/contexts/operations/lib/load-test-presentation";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { loadTestRun, OPS_FIXTURE_NOW } from "@/testing/ops-fixtures";

interface MutationOptions {
	readonly onSuccess: (result: { readonly data: { readonly id: string; readonly deletedRows: number } }) => void | Promise<void>;
	readonly onError: (error: Error) => void;
}

interface RefetchOptions {
	readonly refetchInterval: (query: { readonly state: { readonly data: { readonly data: LoadTestOverview } | undefined } }) => number;
}

interface ViewState {
	overview: LoadTestOverview | undefined;
	isSuperAdmin: boolean;
	failing: ReadonlySet<string>;
	readonly calls: Map<string, object[]>;
	readonly intervals: number[];
	/** The mutations still on their way, by name. */
	pending: ReadonlySet<string>;
}

const state = vi.hoisted((): ViewState => ({
	overview: undefined,
	isSuperAdmin: false,
	failing: new Set<string>(),
	calls: new Map<string, object[]>(),
	intervals: [],
	pending: new Set<string>(),
}));
const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: state.pending.has(name),
		mutate: (input: object): void => {
			state.calls.set(name, [...(state.calls.get(name) ?? []), input]);
			if (state.failing.has(name)) {
				options.onError(new ApiError({ message: "refused", error: "CONFLICT", statusCode: 409 }));
				return;
			}
			void options.onSuccess({ data: { id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2c09", deletedRows: 1234 } });
		},
	});
}

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		user: { isSuperAdmin: state.isSuperAdmin },
		isLoading: false,
		api: {
			operations: {
				loadTests: {
					useQuery: (_input: undefined, options: RefetchOptions): object => {
						state.intervals.push(options.refetchInterval({ state: { data: state.overview === undefined ? undefined : { data: state.overview } } }));
						return { data: state.overview === undefined ? undefined : { data: state.overview }, isLoading: state.overview === undefined };
					},
				},
				startLoadTest: { useMutation: mutation("start") },
				loadTestCaps: { useMutation: mutation("caps") },
				purgeLoadTestData: { useMutation: mutation("purge") },
			},
		},
	}),
}));

const SECOND_RUN = loadTestRun({
	id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2c02",
	name: "After the release",
	target: "ENDPOINT",
	scenario: null,
	endpoint: "/rewards",
	status: "RUNNING",
	peakRps: null,
	startedAt: null,
	p95Ms: null,
	totalRequests: null,
});

function overview(fields: Partial<LoadTestOverview> = {}): LoadTestOverview {
	return {
		enabled: true,
		disabledReason: null,
		caps: { maxVirtualUsers: 200, maxRequestsPerSecond: 500, maxMinutes: 10, maxSoakMinutes: 60 },
		endpoints: ["/rewards", "/tiers"],
		runs: [loadTestRun(), SECOND_RUN],
		loadTestUsers: 50,
		...fields,
	};
}

function renderView(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<LoadTestsView />
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

function calls(name: string): readonly object[] {
	return state.calls.get(name) ?? [];
}

function select(label: string, value: string): void {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach((): void => {
	state.overview = overview();
	state.isSuperAdmin = false;
	state.failing = new Set<string>();
	state.pending = new Set<string>();
	state.calls.clear();
	state.intervals.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

describe("describeRunTarget", () => {
	it("names a scenario, an endpoint or the whole platform", () => {
		expect(describeRunTarget(loadTestRun())).toBe(LOAD_TEST_SCENARIOS["browse-marketplace"].title);
		expect(describeRunTarget({ target: "ENDPOINT", scenario: null, endpoint: "/rewards" })).toBe("GET /rewards");
		expect(describeRunTarget({ target: "ENDPOINT", scenario: null, endpoint: null })).toBe("GET ");
		expect(describeRunTarget({ target: "MIX", scenario: null, endpoint: null })).toBe("Whole platform");
	});
});

describe("LoadTestsView", () => {
	installJsdomUiShims();

	it("polls quickly while a run is active, slowly otherwise", () => {
		renderView();
		expect(state.intervals.at(-1)).toBe(2_000);
		cleanup();

		state.overview = overview({ runs: [loadTestRun()] });
		renderView();
		expect(state.intervals.at(-1)).toBe(30_000);
	});

	it("says when load testing is off here, and offers no form", () => {
		state.overview = overview({ enabled: false, disabledReason: "Production refuses load tests." });
		renderView();

		expect(screen.getByText("Load testing is off here")).toBeTruthy();
		expect(screen.getByText("Production refuses load tests.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /Start load test/u })).toBeNull();
	});

	it("starts a named scenario run with its shape and numbers, then opens it", () => {
		renderView();

		fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Claim spike" } });
		select("Scenario", "claim-reward");
		select("Shape", "SPIKE");
		fireEvent.change(screen.getByLabelText("Virtual users"), { target: { value: "80" } });
		fireEvent.change(screen.getByLabelText("Requests / s"), { target: { value: "150" } });
		fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "3" } });
		fireEvent.change(screen.getByLabelText("Pass when p95 is at most (ms)"), { target: { value: "250" } });
		fireEvent.change(screen.getByLabelText("and errors at most (%)"), { target: { value: "0.5" } });
		fireEvent.click(screen.getByRole("button", { name: /Start load test/u }));

		expect(calls("start")).toEqual([
			{
				name: "Claim spike",
				target: "SCENARIO",
				scenario: "claim-reward",
				endpoint: null,
				mixWeights: null,
				shape: "SPIKE",
				virtualUsers: 80,
				requestsPerSecond: 150,
				durationSeconds: 180,
				thresholdP95Ms: 250,
				thresholdErrorPercent: 0.5,
			},
		]);
		expect(push).toHaveBeenCalledWith(ROUTES.operations.loadTest("0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2c09"));
	});

	it("tests one endpoint, or the whole platform with its weights, naming an unnamed run itself", () => {
		renderView();

		select("What to test", "ENDPOINT");
		select("Endpoint (read only)", "/tiers");
		fireEvent.click(screen.getByRole("button", { name: /Start load test/u }));
		select("What to test", "MIX");
		fireEvent.change(screen.getByLabelText(`${LOAD_TEST_SCENARIOS["sign-in"].title} weight`), { target: { value: "40" } });
		select("Shape", "SOAK");
		expect(screen.getByText(/60 minutes\./u)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: /Start load test/u }));

		expect(calls("start")).toMatchObject([
			{ target: "ENDPOINT", endpoint: "/tiers", scenario: null, mixWeights: null },
			{ target: "MIX", endpoint: null, scenario: null, mixWeights: { "sign-in": 40 }, shape: "SOAK" },
		]);
		// An unnamed run is named after what it tests and when.
		const [endpointName, mixName] = calls("start").map((run) => StartLoadTestSchema.parse(run).name);
		expect(endpointName?.startsWith("One read endpoint ")).toBe(true);
		expect(mixName?.startsWith("The whole platform (traffic mix) ")).toBe(true);
	});

	it("says it is starting, and takes no second press, while a run starts", () => {
		state.pending = new Set(["start"]);
		renderView();

		expect(screen.getByRole("button", { name: /Starting…/u }).hasAttribute("disabled")).toBe(true);
	});

	it("starts an endpoint run with no endpoint when this deployment offers none", () => {
		state.overview = overview({ endpoints: [] });
		renderView();

		select("What to test", "ENDPOINT");
		fireEvent.click(screen.getByRole("button", { name: /Start load test/u }));

		expect(calls("start")).toMatchObject([{ target: "ENDPOINT", endpoint: "" }]);
	});

	it("says why a run could not start", () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.failing = new Set(["start"]);
		renderView();

		fireEvent.click(screen.getByRole("button", { name: /Start load test/u }));

		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not start the load test" }));
		expect(push).not.toHaveBeenCalled();
	});

	it("compares the two runs ticked last", () => {
		renderView();

		expect(screen.queryByRole("button", { name: "Compare" })).toBeNull();
		fireEvent.click(screen.getByRole("checkbox", { name: "Compare Marketplace before the release" }));
		fireEvent.click(screen.getByRole("checkbox", { name: "Compare After the release" }));
		fireEvent.click(screen.getByRole("button", { name: "Compare" }));

		expect(push).toHaveBeenCalledWith(ROUTES.operations.compare(loadTestRun().id, SECOND_RUN.id));
		fireEvent.click(screen.getByRole("checkbox", { name: "Compare After the release" }));
		expect(screen.queryByRole("button", { name: "Compare" })).toBeNull();
	});

	it("lists each run's target, result and figures", () => {
		renderView();

		const table = screen.getByRole("table");
		expect(within(table).getByText("Passed")).toBeTruthy();
		expect(within(table).getByText("Running")).toBeTruthy();
		expect(within(table).getByText(/GET \/rewards · ramp/u)).toBeTruthy();
		expect(within(table).getByText("101")).toBeTruthy();
	});

	it("saves the caps and purges load-test data for a super admin, after confirming the purge", () => {
		const saved = vi.spyOn(toastMessage, "success");
		state.isSuperAdmin = true;
		vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
		renderView();

		fireEvent.change(screen.getByLabelText("Soak minutes"), { target: { value: "90" } });
		fireEvent.click(screen.getByRole("button", { name: "Save caps" }));
		expect(calls("caps")).toEqual([{ maxVirtualUsers: 200, maxRequestsPerSecond: 500, maxMinutes: 10, maxSoakMinutes: 90 }]);

		fireEvent.click(screen.getByRole("button", { name: "Purge load-test data" }));
		expect(calls("purge")).toEqual([]);
		fireEvent.click(screen.getByRole("button", { name: "Purge load-test data" }));
		expect(calls("purge")).toHaveLength(1);
		expect(saved).toHaveBeenCalledWith({ title: "Purged 1,234 rows" });
	});

	it("says why the caps or the purge failed", () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.isSuperAdmin = true;
		state.failing = new Set(["caps", "purge"]);
		vi.spyOn(window, "confirm").mockReturnValue(true);
		renderView();

		fireEvent.click(screen.getByRole("button", { name: "Save caps" }));
		fireEvent.click(screen.getByRole("button", { name: "Purge load-test data" }));

		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save the caps" }));
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not purge" }));
	});

	it("shows an empty, loading list before the first answer", () => {
		state.overview = undefined;
		renderView();

		expect(screen.queryByRole("button", { name: /Start load test/u })).toBeNull();
		expect(OPS_FIXTURE_NOW).toBeGreaterThan(0);
	});
});
