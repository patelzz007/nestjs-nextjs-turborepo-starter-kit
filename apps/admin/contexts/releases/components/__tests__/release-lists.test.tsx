// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { PERMISSION, type CapabilitySlug, type DynamicConfigSummary, type Experiment, type FeatureFlagSummary, type FlagGroup } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DynamicConfigsList } from "@/contexts/releases/components/dynamic-configs-list";
import { ExperimentsList } from "@/contexts/releases/components/experiments-list";
import { FeatureFlagsList } from "@/contexts/releases/components/feature-flags-list";
import { FlagGroupsList } from "@/contexts/releases/components/flag-groups-list";
import { ROUTES } from "@/lib/routes";
import { dynamicConfigDetail, experiment, featureFlagDetail, flagGroup, RELEASE_FIXTURE_NOW } from "@/testing/release-fixtures";

interface ListsState {
	flags: readonly FeatureFlagSummary[] | undefined;
	configs: readonly DynamicConfigSummary[] | undefined;
	groups: readonly FlagGroup[] | undefined;
	experiments: readonly Experiment[] | undefined;
	approvalsRequired: boolean | undefined;
}

const state = vi.hoisted((): ListsState => ({ flags: undefined, configs: undefined, groups: undefined, experiments: undefined, approvalsRequired: undefined }));

/** A list query's answer: `{ data: { [key]: rows } }`, or nothing while it loads. */
function answer(key: string, rows: readonly object[] | undefined): object {
	return { data: rows === undefined ? undefined : { data: { [key]: rows } } };
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			featureFlags: {
				list: { useQuery: (): object => answer("flags", state.flags) },
				configs: { useQuery: (): object => answer("configs", state.configs) },
				groups: { useQuery: (): object => answer("groups", state.groups) },
				experiments: { useQuery: (): object => answer("experiments", state.experiments) },
				environment: {
					useQuery: (): object => ({
						data: state.approvalsRequired === undefined ? undefined : { data: { environment: "production", approvalsRequired: state.approvalsRequired } },
					}),
				},
			},
		},
	}),
}));

function renderList(list: React.ReactElement, capabilities: readonly CapabilitySlug[] = []): void {
	render(
		<SessionAbilityProvider capabilities={capabilities} namespace="platform">
			{list}
		</SessionAbilityProvider>,
		{ wrapper: ClientTestProviders },
	);
}

function rowOf(table: string, name: string): HTMLElement {
	const row = within(screen.getByRole("table", { name: table }))
		.getByRole("link", { name })
		.closest("tr");
	if (row === null) {
		throw new Error(`${name} has no row in ${table}`);
	}
	return row;
}

beforeEach((): void => {
	state.flags = undefined;
	state.configs = undefined;
	state.groups = undefined;
	state.experiments = undefined;
	state.approvalsRequired = undefined;
});

afterEach((): void => {
	cleanup();
});

describe("FeatureFlagsList", () => {
	it("holds a placeholder until the flags arrive", () => {
		renderList(<FeatureFlagsList />);

		expect(screen.queryByRole("table", { name: "Feature flags" })).toBeNull();
	});

	it("says how each flag is decided now, strongest state first", () => {
		state.approvalsRequired = true;
		state.flags = [
			featureFlagDetail(),
			featureFlagDetail({ key: "showcase", title: "Showcase", killSwitch: { on: true, reason: "Outage", changedAt: RELEASE_FIXTURE_NOW, changedByName: "Ada" } }),
			featureFlagDetail({ key: "web-activity", title: "Web activity", ruleCount: 1, pendingRevision: 4, overrideCount: 2 }),
			featureFlagDetail({ key: "merchant-invites", title: "Merchant invites", ruleCount: 0, overrideCount: 0, defaultOn: true, readyToRemove: "ALWAYS_ON", updatedAt: null }),
			featureFlagDetail({ key: "mobile-analytics", title: "Mobile analytics", ruleCount: 0, overrideCount: 0, defaultOn: false }),
		];
		renderList(<FeatureFlagsList />);

		expect(rowOf("Feature flags", "Customer tiers").textContent).toContain("2 rules");
		expect(rowOf("Feature flags", "Customer tiers").textContent).toContain("1 override");
		expect(rowOf("Feature flags", "Showcase").textContent).toContain("Killed");
		expect(rowOf("Feature flags", "Web activity").textContent).toMatch(/1 rule(?!s).*Change waiting.*2 overrides/u);
		expect(rowOf("Feature flags", "Merchant invites").textContent).toMatch(/Ready to remove from code.*Default: on/u);
		expect(rowOf("Feature flags", "Mobile analytics").textContent).toContain("Default: off");
		expect(screen.getByRole("link", { name: "Customer tiers" }).getAttribute("href")).toBe(ROUTES.releases.flag("customer-tiers"));
	});
});

describe("DynamicConfigsList", () => {
	it("holds a placeholder until the configs arrive", () => {
		renderList(<DynamicConfigsList />);

		expect(screen.queryByRole("table", { name: "Dynamic configs" })).toBeNull();
	});

	it("counts each config's values and rules, and says when an experiment or a change is waiting", () => {
		state.approvalsRequired = false;
		state.configs = [
			dynamicConfigDetail(),
			dynamicConfigDetail({ title: "Claim button, test", valueCount: 1, ruleCount: 0, runningExperimentId: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1f01", pendingRevision: 4 }),
		];
		renderList(<DynamicConfigsList />);

		expect(rowOf("Dynamic configs", "Reward claim button").textContent).toMatch(/2 values.*1 rule(?!s)/u);
		expect(rowOf("Dynamic configs", "Claim button, test").textContent).toMatch(/1 value(?!s).*0 rules.*Experiment running.*Change waiting/u);
	});
});

describe("FlagGroupsList", () => {
	it("holds a placeholder, then says when there are no groups", () => {
		renderList(<FlagGroupsList />);
		expect(screen.queryByRole("table", { name: "Flag groups" })).toBeNull();
		cleanup();

		state.groups = [];
		renderList(<FlagGroupsList />);
		expect(screen.getByText("No groups yet.")).toBeTruthy();
	});

	it("describes condition groups and listed groups, and what names them", () => {
		state.groups = [
			flagGroup(),
			flagGroup({ id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1e02", key: "beta", name: "Beta", definition: { kind: "LIST", unit: "TENANT" }, memberCount: 3, usedBy: [] }),
			flagGroup({ id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1e03", key: "solo", name: "Solo", definition: { kind: "LIST", unit: "USER" }, memberCount: 1 }),
			flagGroup({
				id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1e04",
				key: "two-rules",
				name: "Two rules",
				definition: {
					kind: "CONDITIONS",
					conditions: [
						{ attribute: "PLATFORM_STAFF", is: true },
						{ attribute: "EMAIL_DOMAIN", operator: "IN", values: ["example.com"] },
					],
				},
			}),
		];
		renderList(<FlagGroupsList />, [PERMISSION.FEATURE_FLAG_GROUP.UPDATE]);

		expect(rowOf("Flag groups", "Staff").textContent).toMatch(/1 condition(?!s).*customer-tiers/u);
		expect(rowOf("Flag groups", "Beta").textContent).toMatch(/3 merchants.*—/u);
		expect(rowOf("Flag groups", "Solo").textContent).toContain("1 person");
		expect(rowOf("Flag groups", "Two rules").textContent).toContain("2 conditions");
		expect(screen.getByText("New group").closest("a")?.getAttribute("href")).toBe(ROUTES.releases.groups.create);
	});

	it("offers no new group to a reader", () => {
		state.groups = [];
		renderList(<FlagGroupsList />);

		expect(screen.queryByText("New group")).toBeNull();
	});
});

describe("ExperimentsList", () => {
	it("holds a placeholder, then says when there are no experiments", () => {
		renderList(<ExperimentsList />);
		expect(screen.queryByRole("table", { name: "Experiments" })).toBeNull();
		cleanup();

		state.experiments = [];
		renderList(<ExperimentsList />);
		expect(screen.getByText("No experiments yet.")).toBeTruthy();
		expect(screen.queryByText("Plan an experiment")).toBeNull();
	});

	it("lists each experiment with its status and dates, and offers planning one", () => {
		state.experiments = [
			experiment(),
			experiment({ id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1f02", name: "Earlier test", status: "STOPPED", startedAt: RELEASE_FIXTURE_NOW, stoppedAt: RELEASE_FIXTURE_NOW }),
		];
		renderList(<ExperimentsList />, [PERMISSION.EXPERIMENT.UPDATE]);

		expect(rowOf("Experiments", "Bold claim button").textContent).toContain("reward-claim-cta");
		expect(rowOf("Experiments", "Earlier test")).toBeTruthy();
		expect(screen.getByText("Plan an experiment").closest("a")?.getAttribute("href")).toBe(ROUTES.releases.experiments.create);
	});
});
