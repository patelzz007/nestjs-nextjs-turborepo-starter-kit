// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { PERMISSION, type CapabilitySlug, type DynamicConfigDetail, type Revision } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DynamicConfigDetailView } from "@/contexts/releases/components/dynamic-config-detail";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { configRevision, dynamicConfigDetail, experiment, GRACE_USER_ID, RELEASE_FIXTURE_NOW } from "@/testing/release-fixtures";

interface MutationOptions {
	readonly onSuccess?: () => Promise<void>;
	readonly onError?: (error: Error) => void;
}

interface DetailState {
	config: DynamicConfigDetail | undefined;
	revisions: readonly Revision[] | undefined;
	checkedValue: string | null;
	failing: ReadonlySet<string>;
	readonly calls: Map<string, object[]>;
}

const state = vi.hoisted((): DetailState => ({ config: undefined, revisions: undefined, checkedValue: null, failing: new Set<string>(), calls: new Map<string, object[]>() }));

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: false,
		mutateAsync: async (input: object): Promise<object> => {
			state.calls.set(name, [...(state.calls.get(name) ?? []), input]);
			if (state.failing.has(name)) {
				const error = new ApiError({ message: `${name} was refused`, error: "CONFLICT", statusCode: 409 });
				options.onError?.(error);
				throw error;
			}
			await options.onSuccess?.();
			return { data: { result: { valueName: state.checkedValue, source: state.checkedValue === null ? "DEFAULT" : "RULE" }, trace: [] } };
		},
	});
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		user: { id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1a01" },
		api: {
			featureFlags: {
				config: { useQuery: (): object => ({ data: state.config === undefined ? undefined : { data: state.config } }) },
				configRevisions: { useQuery: (): object => ({ data: state.revisions === undefined ? undefined : { data: { revisions: state.revisions } } }) },
				environment: { useQuery: (): object => ({ data: undefined }) },
				promotionExport: { fetchOrThrow: vi.fn() },
				decideConfigRevision: { useMutation: mutation("decide") },
				checkConfig: { useMutation: mutation("check") },
			},
		},
	}),
}));

const EVERY_CONFIG_PERMISSION: readonly CapabilitySlug[] = [PERMISSION.DYNAMIC_CONFIG.READ, PERMISSION.DYNAMIC_CONFIG.UPDATE, PERMISSION.DYNAMIC_CONFIG.APPROVE];

function renderDetail(capabilities: readonly CapabilitySlug[] = EVERY_CONFIG_PERMISSION): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={capabilities} namespace="platform">
				<DynamicConfigDetailView configKey="reward-claim-cta" />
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
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(RELEASE_FIXTURE_NOW);
	state.config = dynamicConfigDetail();
	state.revisions = [configRevision()];
	state.checkedValue = "bold";
	state.failing = new Set<string>();
	state.calls.clear();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.clearAllMocks();
});

describe("DynamicConfigDetailView", () => {
	installJsdomUiShims();

	it("holds a placeholder until the config arrives", () => {
		state.config = undefined;
		renderDetail();

		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
	});

	it("shows the live values, the rules, the code default and who it reached", () => {
		renderDetail();

		expect(screen.getByRole("heading", { level: 1, name: "Reward claim button" })).toBeTruthy();
		expect(screen.getByText("Decided per person · read by web")).toBeTruthy();
		expect(screen.getByText("Values and rules (revision 3)")).toBeTruthy();
		expect(screen.getByText(/The code default when nothing decides: \{"emphasis":"standard"\}/u)).toBeTruthy();
		expect(screen.getByText("Staff see bold")).toBeTruthy();
		expect(screen.getByText("Edit values and rules").closest("a")?.getAttribute("href")).toBe(ROUTES.releases.editConfig("reward-claim-cta"));
	});

	it("says there are no values before the first revision, and links a running experiment", () => {
		state.config = dynamicConfigDetail({ live: null, runningExperimentId: experiment().id });
		renderDetail();

		expect(screen.getByText("Values and rules")).toBeTruthy();
		expect(screen.getByText("No values yet: everyone gets the code default.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Open it" }).getAttribute("href")).toBe(ROUTES.releases.experiments.detail(experiment().id));
		expect(screen.queryByRole("button", { name: /Export/u })).toBeNull();
	});

	it("approves another person's pending change, previewing what it would put live", async () => {
		state.config = dynamicConfigDetail({ pending: configRevision({ status: "PENDING", number: 4, authorUserId: GRACE_USER_ID, expiresAt: RELEASE_FIXTURE_NOW }) });
		renderDetail();

		expect(screen.getByText("Change 4 is waiting for approval")).toBeTruthy();
		expect(screen.queryByText("Edit values and rules")).toBeNull();
		fireEvent.change(screen.getByLabelText("Why approve"), { target: { value: "Checked with design" } });
		await press("Approve and put live");

		await waitFor((): void => {
			expect(state.calls.get("decide")).toEqual([{ key: "reward-claim-cta", number: 4, decision: "APPROVE", reason: "Checked with design" }]);
		});
	});

	it("previews a pending change that empties the config", () => {
		state.config = dynamicConfigDetail({ pending: flagContentRevision() });
		renderDetail();

		expect(screen.getAllByText("No values yet: everyone gets the code default.")).toHaveLength(1);
	});

	it("keeps a refused decision's reason for another try", async () => {
		state.failing = new Set(["decide"]);
		state.config = dynamicConfigDetail({ pending: configRevision({ status: "PENDING", number: 4, authorUserId: GRACE_USER_ID, expiresAt: RELEASE_FIXTURE_NOW }) });
		renderDetail();

		fireEvent.change(screen.getByLabelText("Why reject"), { target: { value: "Not before Monday" } });
		await press("Reject");

		await waitFor((): void => {
			expect(state.calls.get("decide")).toHaveLength(1);
		});
		expect(screen.getByLabelText("Why reject")).toHaveProperty("value", "Not before Monday");
	});

	it("offers a reader neither editing nor deciding", () => {
		state.config = dynamicConfigDetail({ pending: configRevision({ status: "PENDING", number: 4, authorUserId: GRACE_USER_ID, expiresAt: RELEASE_FIXTURE_NOW }) });
		renderDetail([PERMISSION.DYNAMIC_CONFIG.READ]);

		expect(screen.queryByText("Edit values and rules")).toBeNull();
		expect(screen.getByText("You can't approve changes here.")).toBeTruthy();
	});

	it("checks which value a subject gets, or that the code default decides", async () => {
		renderDetail();

		await press("Check");
		await waitFor((): void => {
			expect(screen.getByText("bold · Rule")).toBeTruthy();
		});
		cleanup();

		state.checkedValue = null;
		renderDetail();
		await press("Check");
		await waitFor((): void => {
			expect(screen.getByText("the code default · Code default")).toBeTruthy();
		});
	});

	it("shows no answer when a check is refused", async () => {
		state.failing = new Set(["check"]);
		renderDetail();

		await press("Check");

		await waitFor((): void => {
			expect(state.calls.get("check")).toHaveLength(1);
		});
		expect(screen.queryByText(/· Rule/u)).toBeNull();
	});
});

/** A pending revision whose content is not a config's (the console then shows no values). */
function flagContentRevision(): Revision {
	return configRevision({ status: "PENDING", number: 4, authorUserId: GRACE_USER_ID, expiresAt: RELEASE_FIXTURE_NOW, content: { kind: "FLAG", rules: [] } });
}
