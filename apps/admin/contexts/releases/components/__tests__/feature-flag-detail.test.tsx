// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { PERMISSION, type CapabilitySlug, type FeatureFlagDetail, type Revision } from "@workspace/shared";
import { chooseOption } from "@workspace/ui/testing/select";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FeatureFlagDetailView } from "@/contexts/releases/components/feature-flag-detail";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { ADA_USER_ID, featureFlagDetail, flagRevision, GRACE_USER_ID, RELEASE_FIXTURE_NOW, STAFF_RULE_ID } from "@/testing/release-fixtures";

interface MutationOptions {
	readonly onSuccess?: () => Promise<void>;
	readonly onError?: (error: Error) => void;
}

interface DetailState {
	flag: FeatureFlagDetail | undefined;
	revisions: readonly Revision[] | undefined;
	userId: string;
	failing: ReadonlySet<string>;
	/** What the next check decides: on or off. */
	checkOn: boolean;
	readonly calls: Map<string, object[]>;
}

const state = vi.hoisted((): DetailState => ({
	flag: undefined,
	revisions: undefined,
	userId: "",
	failing: new Set<string>(),
	checkOn: true,
	calls: new Map<string, object[]>(),
}));

/** The check's answer: on, decided by the staff rule, after skipping the kill switch. */
const CHECK_RESULT = {
	result: { on: true, source: "RULE" },
	trace: [
		{ step: "KILL_SWITCH", label: "Kill switch", matched: false, failedAttribute: null, detail: "Not thrown" },
		{ step: "RULE", label: "Staff first", matched: true, failedAttribute: null, detail: null },
		{ step: "RULE", label: "Beta testers", matched: false, failedAttribute: "FLAG_GROUP", detail: null },
	],
};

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
			return { data: { ...CHECK_RESULT, result: { ...CHECK_RESULT.result, on: state.checkOn } } };
		},
	});
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		user: { id: state.userId },
		api: {
			featureFlags: {
				detail: { useQuery: (): object => ({ data: state.flag === undefined ? undefined : { data: state.flag } }) },
				revisions: { useQuery: (): object => ({ data: state.revisions === undefined ? undefined : { data: { revisions: state.revisions } } }) },
				environment: { useQuery: (): object => ({ data: { data: { environment: "production", approvalsRequired: true } } }) },
				subjects: { useQuery: (): object => ({ data: { data: { subjects: [{ id: GRACE_USER_ID, name: "Grace Hopper", detail: null }] } } }) },
				promotionExport: { fetchOrThrow: vi.fn() },
				setKillSwitch: { useMutation: mutation("killSwitch") },
				setOverride: { useMutation: mutation("setOverride") },
				removeOverride: { useMutation: mutation("removeOverride") },
				decideRevision: { useMutation: mutation("decide") },
				check: { useMutation: mutation("check") },
			},
		},
	}),
}));

const EVERY_FLAG_PERMISSION: readonly CapabilitySlug[] = [PERMISSION.FEATURE_FLAG.READ, PERMISSION.FEATURE_FLAG.UPDATE, PERMISSION.FEATURE_FLAG.APPROVE];

function renderDetail(capabilities: readonly CapabilitySlug[] = EVERY_FLAG_PERMISSION): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={capabilities} namespace="platform">
				<FeatureFlagDetailView flagKey="customer-tiers" />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

function calls(name: string): readonly object[] {
	return state.calls.get(name) ?? [];
}

async function submitReason(label: string, reason: string, button: string): Promise<void> {
	fireEvent.change(screen.getByLabelText(label), { target: { value: reason } });
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name: button }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(RELEASE_FIXTURE_NOW);
	state.flag = featureFlagDetail();
	state.revisions = [flagRevision()];
	state.userId = ADA_USER_ID;
	state.failing = new Set<string>();
	state.checkOn = true;
	state.calls.clear();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.clearAllMocks();
});

describe("FeatureFlagDetailView", () => {
	installJsdomUiShims();

	it("holds a placeholder until the flag arrives", () => {
		state.flag = undefined;
		renderDetail();

		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
	});

	it("describes the flag, its live rules, its overrides and who it reached", () => {
		renderDetail();

		expect(screen.getByRole("heading", { level: 1, name: "Customer tiers" })).toBeTruthy();
		expect(screen.getByText(/Decided per person · read by web, mobile · 1,250 checks in the last day/u)).toBeTruthy();
		expect(screen.getByText("Rules (revision 3)")).toBeTruthy();
		expect(screen.getByText("Staff first")).toBeTruthy();
		expect(within(screen.getByRole("table", { name: "Overrides" })).getByText(/Grace Hopper/u)).toBeTruthy();
		expect(screen.getByRole("table", { name: "Last 24 hours" })).toBeTruthy();
		expect(screen.getByText("Edit rules").closest("a")?.getAttribute("href")).toBe("/releases/flags/customer-tiers/edit");
		expect(screen.getByRole("button", { name: /Export/u })).toBeTruthy();
	});

	it("throws the kill switch with a reason", async () => {
		renderDetail();

		await submitReason("Why throw it", "Redemptions are failing at the tills", "Throw the kill switch");

		await waitFor((): void => {
			expect(calls("killSwitch")).toEqual([{ key: "customer-tiers", on: true, reason: "Redemptions are failing at the tills" }]);
		});
	});

	it("explains a thrown kill switch and releases it", async () => {
		state.flag = featureFlagDetail({
			killSwitch: { on: true, reason: "Till outage", changedAt: RELEASE_FIXTURE_NOW, changedByName: "Grace" },
			readyToRemove: "KILLED",
			live: null,
		});
		renderDetail();

		expect(screen.getByText(/by Grace: Till outage\. Off for everyone/u)).toBeTruthy();
		expect(screen.getByText(/Ready to remove from code/u)).toBeTruthy();
		expect(screen.getByText("Rules")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /Export/u })).toBeNull();
		await submitReason("Why release it", "The fix is deployed", "Release the kill switch");

		await waitFor((): void => {
			expect(calls("killSwitch")).toEqual([{ key: "customer-tiers", on: false, reason: "The fix is deployed" }]);
		});
	});

	it("names a kill switch thrown by an unknown person without a name", () => {
		state.flag = featureFlagDetail({ killSwitch: { on: true, reason: null, changedAt: RELEASE_FIXTURE_NOW, changedByName: null } });
		renderDetail();

		expect(screen.getByText(/: \. Off for everyone, overrides included\./u)).toBeTruthy();
	});

	it("approves another person's pending change, and keeps the rules editor closed meanwhile", async () => {
		state.flag = featureFlagDetail({
			pending: flagRevision({ status: "PENDING", number: 4, authorUserId: GRACE_USER_ID, authorName: "Grace", expiresAt: RELEASE_FIXTURE_NOW }),
		});
		renderDetail();

		expect(screen.getByText("Change 4 is waiting for approval")).toBeTruthy();
		expect(screen.queryByText("Edit rules")).toBeNull();
		await submitReason("Why approve", "Checked with the team", "Approve and put live");

		await waitFor((): void => {
			expect(calls("decide")).toEqual([{ key: "customer-tiers", number: 4, decision: "APPROVE", reason: "Checked with the team" }]);
		});
	});

	it("rejects a pending change", async () => {
		state.flag = featureFlagDetail({ pending: flagRevision({ status: "PENDING", number: 4, authorUserId: GRACE_USER_ID, expiresAt: RELEASE_FIXTURE_NOW }) });
		renderDetail();

		await submitReason("Why reject", "Not before Monday", "Reject");

		await waitFor((): void => {
			expect(calls("decide")).toEqual([{ key: "customer-tiers", number: 4, decision: "REJECT", reason: "Not before Monday" }]);
		});
	});

	it("names the author of a pending change plainly when their account is gone", () => {
		state.flag = featureFlagDetail({ pending: flagRevision({ status: "PENDING", number: 4, authorUserId: null, authorName: null, expiresAt: RELEASE_FIXTURE_NOW }) });
		renderDetail();

		expect(screen.getByText(/^Proposed by someone on /u)).toBeTruthy();
	});

	it("leaves one's own pending change to someone else", () => {
		state.flag = featureFlagDetail({ pending: flagRevision({ status: "PENDING", number: 4, authorUserId: ADA_USER_ID, expiresAt: RELEASE_FIXTURE_NOW }) });
		renderDetail();

		expect(screen.getByText("Someone other than you has to approve or reject it.")).toBeTruthy();
	});

	it("offers a reader no kill switch, no editing and no decisions", () => {
		state.flag = featureFlagDetail({ pending: flagRevision({ status: "PENDING", number: 4, authorUserId: null, expiresAt: RELEASE_FIXTURE_NOW }) });
		renderDetail([PERMISSION.FEATURE_FLAG.READ]);

		expect(screen.queryByRole("button", { name: "Throw the kill switch" })).toBeNull();
		expect(screen.queryByText("Edit rules")).toBeNull();
		expect(screen.getByText("You can't approve changes here.")).toBeTruthy();
	});

	it("checks a subject and shows every step that decided it", async () => {
		renderDetail();

		fireEvent.change(screen.getByLabelText("Person (user id)"), { target: { value: GRACE_USER_ID } });
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Check" }));
			await Promise.resolve();
		});

		await waitFor((): void => {
			expect(screen.getByText("On · Rule")).toBeTruthy();
		});
		expect(calls("check")).toMatchObject([{ key: "customer-tiers", subject: { userId: GRACE_USER_ID, app: "web" } }]);
		expect(screen.getByText("(Flag group didn't match)")).toBeTruthy();
		expect(screen.getByText("Not thrown")).toBeTruthy();
	});

	it("says a check came out off", async () => {
		state.checkOn = false;
		renderDetail();

		fireEvent.change(screen.getByLabelText("Person (user id)"), { target: { value: GRACE_USER_ID } });
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Check" }));
			await Promise.resolve();
		});

		await waitFor((): void => {
			expect(screen.getByText("Off · Rule")).toBeTruthy();
		});
	});

	it("names the code default a flag falls back to", () => {
		state.flag = featureFlagDetail({ defaultOn: true });
		renderDetail();

		expect(screen.getByText(/On \(the code default\)/u)).toBeTruthy();
	});

	it("forces a person on with an override, and removes one, for this flag", async () => {
		renderDetail();

		await chooseOption("Person", "Grace Hopper");
		fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: "QA account" } });
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Add override" }));
			await Promise.resolve();
		});
		await waitFor((): void => {
			expect(calls("setOverride")).toEqual([{ key: "customer-tiers", unit: "USER", subjectId: GRACE_USER_ID, on: true, reason: "QA account" }]);
		});

		await submitReason("Why remove it", "Support case closed", "Remove");
		await waitFor((): void => {
			expect(calls("removeOverride")).toEqual([expect.objectContaining({ key: "customer-tiers", reason: "Support case closed" })]);
		});
	});

	it("reports a kill switch that could not be changed", async () => {
		state.failing = new Set(["killSwitch"]);
		renderDetail();

		await submitReason("Why throw it", "Redemptions are failing at the tills", "Throw the kill switch");

		await waitFor((): void => {
			expect(calls("killSwitch")).toHaveLength(1);
		});
		expect(screen.getByLabelText("Why throw it")).toHaveProperty("value", "Redemptions are failing at the tills");
	});

	it("lists the history once it loads", () => {
		state.revisions = [flagRevision(), flagRevision({ id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b1c02", number: 2, status: "SUPERSEDED" })];
		renderDetail();

		expect(within(screen.getByRole("table", { name: "Revisions" })).getAllByRole("row").length).toBeGreaterThan(2);
		expect(STAFF_RULE_ID).toBeTruthy();
	});
});
