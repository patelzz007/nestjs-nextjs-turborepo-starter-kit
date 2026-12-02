// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { ExperimentDetailSchema, PERMISSION, type CapabilitySlug, type Experiment, type ExperimentDetail } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExperimentDetailView } from "@/contexts/releases/components/experiment-detail";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { experiment, RELEASE_FIXTURE_NOW } from "@/testing/release-fixtures";

interface MutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface DetailState {
	experiment: ExperimentDetail | undefined;
	failing: ReadonlySet<string>;
	readonly calls: Map<string, object[]>;
}

const state = vi.hoisted((): DetailState => ({ experiment: undefined, failing: new Set<string>(), calls: new Map<string, object[]>() }));

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: false,
		mutateAsync: async (input: object): Promise<void> => {
			state.calls.set(name, [...(state.calls.get(name) ?? []), input]);
			if (state.failing.has(name)) {
				const error = new ApiError({ message: `${name} was refused`, error: "CONFLICT", statusCode: 409 });
				options.onError(error);
				throw error;
			}
			await options.onSuccess();
		},
	});
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			featureFlags: {
				experiment: { useQuery: (): object => ({ data: state.experiment === undefined ? undefined : { data: state.experiment } }) },
				startExperiment: { useMutation: mutation("start") },
				stopExperiment: { useMutation: mutation("stop") },
			},
		},
	}),
}));

/** The experiment with its results: none yet, unless `results` says otherwise. */
function detail(fields: Partial<Experiment> = {}, results: readonly object[] = []): ExperimentDetail {
	const base = experiment(fields);
	return ExperimentDetailSchema.parse({ ...base, results: { experimentId: base.id, computedAt: results.length === 0 ? null : RELEASE_FIXTURE_NOW, results } });
}

/** Claims per person: bold clearly ahead, sign-ins clearly behind, one variant still too thin to compare. */
const RESULTS: readonly object[] = [
	{ metric: "reward-claims", valueName: "standard", subjects: 1200, mean: 0.41, delta: null, ciLow: null, ciHigh: null, significant: false },
	{ metric: "reward-claims", valueName: "bold", subjects: 1180, mean: 0.52, delta: 0.11, ciLow: 0.04, ciHigh: 0.18, significant: true },
	{ metric: "sign-ins", valueName: "standard", subjects: 1200, mean: 2.1, delta: null, ciLow: null, ciHigh: null, significant: false },
	{ metric: "sign-ins", valueName: "bold", subjects: 1180, mean: 1.9, delta: -0.2, ciLow: -0.35, ciHigh: -0.05, significant: true },
];

const CHANGE_EXPERIMENTS: readonly CapabilitySlug[] = [PERMISSION.EXPERIMENT.READ, PERMISSION.EXPERIMENT.UPDATE];

function renderDetail(capabilities: readonly CapabilitySlug[] = CHANGE_EXPERIMENTS): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={capabilities} namespace="platform">
				<ExperimentDetailView experimentId={experiment().id} />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

async function press(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	state.experiment = detail();
	state.failing = new Set<string>();
	state.calls.clear();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("ExperimentDetailView", () => {
	installJsdomUiShims();

	it("holds a placeholder until the experiment arrives", () => {
		state.experiment = undefined;
		renderDetail();

		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
	});

	it("describes a draft's plan, says there are no results yet, and offers editing and starting it", async () => {
		renderDetail();

		expect(screen.getByRole("heading", { level: 1, name: "Bold claim button" })).toBeTruthy();
		expect(screen.getByText(/40% of its audience · standard 50%, bold 50%/u)).toBeTruthy();
		expect(screen.getByRole("link", { name: "reward-claim-cta" }).getAttribute("href")).toBe(ROUTES.releases.config("reward-claim-cta"));
		expect(screen.getByText("No results yet: they appear within an hour of people taking part.")).toBeTruthy();
		expect(screen.getByText("Edit the plan").closest("a")?.getAttribute("href")).toBe(ROUTES.releases.experiments.edit(experiment().id));

		fireEvent.change(screen.getByLabelText("Why start now"), { target: { value: "Design signed off the bold button" } });
		await press("Start experiment");

		await waitFor((): void => {
			expect(state.calls.get("start")).toEqual([{ experimentId: experiment().id, reason: "Design signed off the bold button" }]);
		});
	});

	it("shows each metric's results against the control, marking clear differences", () => {
		state.experiment = detail({ status: "RUNNING", startedAt: RELEASE_FIXTURE_NOW }, RESULTS);
		renderDetail();

		const claims = screen.getByRole("table", { name: "Results: reward-claims" });
		expect(within(claims).getByText("(control)")).toBeTruthy();
		expect(within(claims).getByText("0.04 to 0.18")).toBeTruthy();
		expect(within(claims).getByText("Clear difference")).toBeTruthy();
		expect(within(screen.getByRole("table", { name: "Results: sign-ins" })).getByText("-0.35 to -0.05")).toBeTruthy();
		expect(screen.getByText(/\(primary\)/u)).toBeTruthy();
		expect(screen.getByText(/\(guardrail\)/u)).toBeTruthy();
		expect(screen.queryByText("Edit the plan")).toBeNull();
	});

	it("stops a running experiment with what was learned", async () => {
		state.experiment = detail({ status: "RUNNING", startedAt: RELEASE_FIXTURE_NOW });
		renderDetail();

		fireEvent.change(screen.getByLabelText("Conclusion"), { target: { value: "Bold wins on claims, costs a little on sign-ins." } });
		fireEvent.change(screen.getByLabelText("Why stop now"), { target: { value: "Reached the planned two weeks" } });
		await press("Stop experiment");

		await waitFor((): void => {
			expect(state.calls.get("stop")).toEqual([
				{ experimentId: experiment().id, conclusion: "Bold wins on claims, costs a little on sign-ins.", reason: "Reached the planned two weeks" },
			]);
		});
	});

	it("keeps the stop form when stopping is refused, and asks for a reason first", async () => {
		state.failing = new Set(["stop"]);
		state.experiment = detail({ status: "RUNNING", startedAt: RELEASE_FIXTURE_NOW });
		renderDetail();

		await press("Stop experiment");
		expect(state.calls.get("stop")).toBeUndefined();

		fireEvent.change(screen.getByLabelText("Conclusion"), { target: { value: "Inconclusive" } });
		fireEvent.change(screen.getByLabelText("Why stop now"), { target: { value: "Reached the planned two weeks" } });
		await press("Stop experiment");

		await waitFor((): void => {
			expect(state.calls.get("stop")).toHaveLength(1);
		});
		expect(screen.getByLabelText("Conclusion")).toHaveProperty("value", "Inconclusive");
	});

	it("keeps the reason when starting is refused", async () => {
		state.failing = new Set(["start"]);
		renderDetail();

		fireEvent.change(screen.getByLabelText("Why start now"), { target: { value: "Design signed off the bold button" } });
		await press("Start experiment");

		await waitFor((): void => {
			expect(state.calls.get("start")).toHaveLength(1);
		});
		expect(screen.getByLabelText("Why start now")).toHaveProperty("value", "Design signed off the bold button");
	});

	it("shows a stopped experiment's conclusion, and offers a reader nothing to change", () => {
		state.experiment = detail({ status: "STOPPED", startedAt: RELEASE_FIXTURE_NOW, stoppedAt: RELEASE_FIXTURE_NOW, conclusion: "Bold wins." });
		renderDetail([PERMISSION.EXPERIMENT.READ]);

		expect(screen.getByText("Conclusion")).toBeTruthy();
		expect(screen.getByText("Bold wins.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Stop experiment" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Start experiment" })).toBeNull();
	});
});
