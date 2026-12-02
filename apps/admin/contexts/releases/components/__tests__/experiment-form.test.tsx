// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExperimentSchema, type Experiment } from "@workspace/shared";
import { chooseOption } from "@workspace/ui/testing/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { ExperimentFormPage, VariantsEditor } from "@/contexts/releases/components/experiment-form";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** What a save does when the page calls it: through the page's own callbacks. */
type Outcome = { readonly ok: true } | { readonly ok: false; readonly error: Error };

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: Experiment }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface FormState {
	experiment: Experiment | undefined;
	config: object | undefined;
	outcome: Outcome;
	readonly saved: object[];
}

const state = vi.hoisted((): FormState => ({ experiment: undefined, config: undefined, outcome: { ok: true }, saved: [] }));
const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

function mutation(options: MutationOptions): object {
	return {
		isPending: false,
		mutateAsync: async (input: object): Promise<void> => {
			state.saved.push(input);
			if (state.outcome.ok) {
				await options.onSuccess({ data: SAVED });
				return;
			}
			options.onError(state.outcome.error);
		},
	};
}

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
// A second dynamic config to choose between (the product has one so far), so changing the config can be seen.
vi.mock("@workspace/shared", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/shared")>();
	const { z: zod } = await import("zod");
	return { ...actual, DynamicConfigKeySchema: zod.enum(["reward-claim-cta", "welcome-banner"]) };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			featureFlags: {
				experiment: { useQuery: (): object => ({ data: state.experiment === undefined ? undefined : { data: state.experiment } }) },
				config: { useQuery: (): object => ({ data: state.config === undefined ? undefined : { data: state.config } }) },
				createExperiment: { useMutation: mutation },
				updateExperiment: { useMutation: mutation },
			},
		},
	}),
}));

const SAVED: Experiment = ExperimentSchema.parse({
	id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1d20",
	key: "bold-claim-button",
	configKey: "reward-claim-cta",
	rolloutUnit: "USER",
	status: "DRAFT",
	name: "Bold claim button",
	hypothesis: "A bolder button leads more people to claim",
	trafficPercentage: 40,
	variants: [
		{ valueName: "standard", allocation: 50 },
		{ valueName: "bold", allocation: 50 },
	],
	controlValueName: "standard",
	primaryMetric: "reward-claims",
	guardrailMetrics: ["sign-ins"],
	plannedEndAt: null,
	startedAt: null,
	stoppedAt: null,
	conclusion: null,
	createdByName: "Ada",
	updatedAt: 1_790_812_800_000,
});

/** The config whose live revision holds the two values the variants can name. */
const CONFIG_WITH_VALUES = { live: { content: { kind: "CONFIG", values: [{ name: "standard" }, { name: "bold" }] } } };

function renderPage(experimentId: string | null): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ExperimentFormPage experimentId={experimentId} />
		</QueryClientProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

function type(label: string, value: string): void {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function save(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	state.experiment = undefined;
	state.config = CONFIG_WITH_VALUES;
	state.outcome = { ok: true };
	state.saved.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("ExperimentFormPage", () => {
	installJsdomUiShims();

	/** Fills a complete new plan: two variants (standard, bold), a guardrail and the reason. */
	async function fillNewPlan(): Promise<void> {
		type("Key", " bold-claim-button ");
		type("Name", "Bold claim button");
		type("Hypothesis", "A bolder button leads more people to claim");
		type("Share of the config's audience taking part (%)", "40");
		fireEvent.click(screen.getByRole("button", { name: "Add a variant" }));
		fireEvent.click(screen.getByRole("button", { name: "Add a variant" }));
		const [, secondValue] = screen.getAllByLabelText("Value");
		if (secondValue === undefined) {
			throw new Error("the second variant has no value picker");
		}
		await chooseOption(secondValue, "bold");
		fireEvent.click(screen.getByRole("checkbox", { name: /Sign-ins|sign-ins/iu }));
		type("Why (kept in the audit log)", "Agreed at the release review");
	}

	it("plans a new experiment from two values sharing everyone, then opens it", async () => {
		renderPage(null);

		expect(screen.getByRole("heading", { name: "Plan an experiment" })).toBeTruthy();
		await fillNewPlan();
		await save("Save as a draft");

		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.releases.experiments.detail(SAVED.id));
		});
		expect(state.saved).toEqual([
			expect.objectContaining({
				key: "bold-claim-button",
				configKey: "reward-claim-cta",
				trafficPercentage: 40,
				variants: [
					{ valueName: "standard", allocation: 50 },
					{ valueName: "bold", allocation: 50 },
				],
				controlValueName: "standard",
				guardrailMetrics: ["sign-ins"],
				plannedEndAt: null,
			}),
		]);
	});

	it("stays on the form when a new plan is refused", async () => {
		state.outcome = { ok: false, error: new Error("That key is taken") };
		renderPage(null);
		await fillNewPlan();

		await save("Save as a draft");

		await waitFor((): void => {
			expect(state.saved).toHaveLength(1);
		});
		expect(push).not.toHaveBeenCalled();
		expect(screen.getByRole("heading", { name: "Plan an experiment" })).toBeTruthy();
	});

	it("starts the variants afresh when another config is chosen", async () => {
		renderPage(null);
		fireEvent.click(screen.getByRole("button", { name: "Add a variant" }));
		expect(screen.getAllByLabelText("Value")).toHaveLength(1);

		await chooseOption("Dynamic config", "welcome-banner");

		expect(screen.queryAllByLabelText("Value")).toHaveLength(0);
	});

	it("says what is wrong with an incomplete plan, and saves nothing", async () => {
		renderPage(null);

		await save("Save as a draft");

		expect(await screen.findByText(/Variants must be|Too small|expected/iu)).toBeTruthy();
		expect(state.saved).toEqual([]);
	});

	it("asks for the config's values first when it has none", () => {
		state.config = { live: null };
		renderPage(null);

		expect(screen.getByText("This config has no values yet: add them to the config first.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Add a variant" })).toBeNull();
	});

	it("holds a placeholder while the config or the experiment loads", () => {
		state.config = undefined;
		renderPage(null);
		expect(screen.queryByRole("button", { name: "Add a variant" })).toBeNull();
		cleanup();

		renderPage(SAVED.id);
		expect(screen.queryByRole("heading")).toBeNull();
	});

	it("edits a draft's plan without its key or config, and reports a refused save", async () => {
		state.experiment = SAVED;
		state.outcome = { ok: false, error: new Error("The experiment already started") };
		renderPage(SAVED.id);

		expect(screen.getByRole("heading", { name: `Edit the plan: ${SAVED.name}` })).toBeTruthy();
		expect(screen.queryByLabelText("Key")).toBeNull();
		expect(screen.getByLabelText("Name")).toHaveProperty("value", SAVED.name);
		type("Why (kept in the audit log)", "Shorter run");
		await save("Save the plan");

		await waitFor((): void => {
			expect(state.saved).toEqual([expect.objectContaining({ experimentId: SAVED.id, name: SAVED.name, reason: "Shorter run" })]);
		});
		expect(push).not.toHaveBeenCalled();
	});

	it("saves an edited plan with a planned end, and opens it", async () => {
		state.experiment = SAVED;
		renderPage(SAVED.id);
		type("Planned end (optional)", "2026-12-31T09:00");
		type("Why (kept in the audit log)", "Longer run");

		await save("Save the plan");

		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.releases.experiments.detail(SAVED.id));
		});
		expect(state.saved).toHaveLength(1);
		expect(state.saved.every((saved: object): boolean => z.object({ plannedEndAt: z.number() }).safeParse(saved).success)).toBe(true);
	});

	it("says what is wrong with an edited plan, and saves nothing", async () => {
		state.experiment = SAVED;
		renderPage(SAVED.id);
		type("Name", "");

		await save("Save the plan");

		expect(await screen.findByText(/name|Too small|expected/iu, { selector: "pre, p, li, [role='alert']" })).toBeTruthy();
		expect(state.saved).toEqual([]);
	});

	it("keeps the control among the variants: removing it hands the role to the first left", () => {
		state.experiment = SAVED;
		renderPage(SAVED.id);

		fireEvent.click(screen.getByRole("button", { name: "Remove variant 1" }));

		expect(screen.getByLabelText("Control (what the others are compared with)").textContent).toContain("bold");
		expect(screen.getAllByLabelText("Value")).toHaveLength(1);
	});
});

describe("VariantsEditor", () => {
	installJsdomUiShims();

	it("changes one variant's share, leaving the others", () => {
		const onChange = vi.fn<(variants: { valueName: string; allocation: number }[]) => void>();
		render(<VariantsEditor valueNames={["standard", "bold"]} variants={SAVED.variants} onChange={onChange} />, { wrapper: UiKitTestProviders });

		const [, secondShare] = screen.getAllByLabelText("Share (%)");
		if (secondShare === undefined) {
			throw new Error("the second variant has no share field");
		}
		fireEvent.change(secondShare, { target: { value: "30" } });

		expect(onChange).toHaveBeenCalledWith([
			{ valueName: "standard", allocation: 50 },
			{ valueName: "bold", allocation: 30 },
		]);
	});
});
