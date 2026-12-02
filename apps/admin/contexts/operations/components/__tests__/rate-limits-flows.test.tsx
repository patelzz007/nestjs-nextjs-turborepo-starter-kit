// @vitest-environment jsdom
// The rate limits page's loading, empty and saving paths, with mutations that answer through the page's own callbacks.
// (rate-limits-view.test.tsx covers the listing and the form's parsing.)
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { PERMISSION } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import { chooseOption } from "@workspace/ui/testing/select";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RateLimitsView, toOverrideInput } from "@/contexts/operations/components/rate-limits-view";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

interface MutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface FlowState {
	overview: object | undefined;
	overrides: readonly object[] | undefined;
	failing: boolean;
	/** Every mutation reports itself as still running. */
	pending: boolean;
	readonly calls: Map<string, object[]>;
}

const state = vi.hoisted((): FlowState => ({ overview: undefined, overrides: undefined, failing: false, pending: false, calls: new Map<string, object[]>() }));

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: state.pending,
		mutate: (input: object): void => {
			state.calls.set(name, [...(state.calls.get(name) ?? []), input]);
			if (state.failing) {
				options.onError(new ApiError({ message: "refused", error: "CONFLICT", statusCode: 409 }));
				return;
			}
			void options.onSuccess();
		},
	});
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			operations: {
				rateLimits: { useQuery: (): object => ({ data: state.overview === undefined ? undefined : { data: state.overview } }) },
				rateLimitOverrides: { useQuery: (): object => ({ data: state.overrides === undefined ? undefined : { data: state.overrides } }) },
				liftRateLimitPenalty: { useMutation: mutation("lift") },
				removeRateLimitOverride: { useMutation: mutation("remove") },
				setRateLimitOverride: { useMutation: mutation("set") },
			},
		},
	}),
}));

const TENANT = "0193f2c4-0000-7000-8000-0000000000c1";

const QUIET_OVERVIEW = {
	policies: [{ name: "public", algorithm: "token-bucket", subject: "ip", limit: "50 / s", failMode: "open", penalty: false, refusedLastHour: 0, refusalsByTenMinutes: [] }],
	topSubjects: [{ policyName: "public", subjectKind: "ip", maskedSubject: "198.51.100.•", subjectRef: "b".repeat(32), refusals: 2, penalized: false }],
	exemptions: [],
};

function renderView(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={[PERMISSION.RATE_LIMIT.UPDATE]} namespace="platform">
				<RateLimitsView />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

function calls(name: string): readonly object[] {
	return state.calls.get(name) ?? [];
}

beforeEach((): void => {
	state.overview = QUIET_OVERVIEW;
	state.overrides = [];
	state.failing = false;
	state.pending = false;
	state.calls.clear();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("toOverrideInput", () => {
	it("says the form is wrong as a whole when the problem names no field", () => {
		const result = toOverrideInput({
			tenantId: TENANT,
			policyName: "TENANT_TRAFFIC",
			ratePerSecond: "50",
			burst: "200",
			perWeek: "10",
			expiresOn: "not a date",
			reason: "Launch week",
		});

		expect(result.ok).toBe(false);
	});
});

describe("RateLimitsView flows", () => {
	installJsdomUiShims();

	it("holds placeholders while the policies and the overrides load", () => {
		state.overview = undefined;
		state.overrides = undefined;
		renderView();

		expect(screen.queryByText("Refused most")).toBeNull();
		expect(screen.queryByText("No tenant has its own limit.")).toBeNull();
	});

	it("says no one is refused and no tenant has its own limit, and lists a quiet policy that allows on outage", () => {
		state.overview = { ...QUIET_OVERVIEW, topSubjects: [] };
		renderView();

		expect(screen.getByText("No one is being refused.")).toBeTruthy();
		expect(screen.getByText("No tenant has its own limit.")).toBeTruthy();
		expect(screen.getByText("Allows")).toBeTruthy();
		expect(screen.queryByText(/Never limited/u)).toBeNull();
	});

	it("shows a refused caller who is not penalised without a lift", () => {
		renderView();

		expect(screen.getByText("198.51.100.•")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Lift penalty" })).toBeNull();
	});

	it("saves a traffic override and clears the tenant and reason", async () => {
		const saved = vi.spyOn(toastMessage, "success");
		renderView();

		fireEvent.change(screen.getByLabelText("Tenant ID"), { target: { value: TENANT } });
		fireEvent.change(screen.getByLabelText("Requests per second"), { target: { value: "80" } });
		fireEvent.change(screen.getByLabelText("Burst"), { target: { value: "300" } });
		fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: "Launch week for 40 tills" } });
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Save override" }));
			await Promise.resolve();
		});

		expect(calls("set")).toMatchObject([{ tenantId: TENANT, policyName: "TENANT_TRAFFIC", ratePerSecond: 80, burst: 300, reason: "Launch week for 40 tills" }]);
		expect(saved).toHaveBeenCalledWith(expect.objectContaining({ title: "Override saved" }));
		expect(screen.getByLabelText("Tenant ID")).toHaveProperty("value", "");
	});

	it("says it is saving while a save runs", () => {
		state.pending = true;
		renderView();
		expect(screen.getByRole("button", { name: "Saving…" }).hasAttribute("disabled")).toBe(true);
	});

	it("takes the last day the override holds from the date picker", () => {
		renderView();
		const trigger = screen.getByLabelText("Until");
		const before = trigger.textContent;
		fireEvent.click(trigger);
		const [day] = document.querySelectorAll<HTMLButtonElement>("button[data-day]");
		fireEvent.click(day ?? document.body);
		expect(screen.getByLabelText("Until").textContent).not.toBe(before);
	});

	it("asks broadcasts per week once that policy is picked, and says why a save was refused", async () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.failing = true;
		renderView();

		await chooseOption("Policy", "Broadcasts per week");
		expect(screen.queryByLabelText("Burst")).toBeNull();
		fireEvent.change(screen.getByLabelText("Tenant ID"), { target: { value: TENANT } });
		fireEvent.change(screen.getByLabelText("Broadcasts per week"), { target: { value: "25" } });
		fireEvent.change(screen.getByLabelText("Why (kept in the audit log)"), { target: { value: "Festival season" } });
		fireEvent.click(screen.getByRole("button", { name: "Save override" }));

		expect(calls("set")).toMatchObject([{ policyName: "TENANT_BROADCASTS", perWeek: 25 }]);
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save the override" }));
	});

	it("lifts a penalty and removes an override, saying when either fails", async () => {
		const saved = vi.spyOn(toastMessage, "success");
		const failed = vi.spyOn(toastMessage, "error");
		state.overview = { ...QUIET_OVERVIEW, topSubjects: [{ ...QUIET_OVERVIEW.topSubjects.at(0), penalized: true }] };
		state.overrides = [
			{
				id: "0193f2c4-0000-7000-8000-0000000000e1",
				tenantId: TENANT,
				tenantName: "Sunrise Cafe",
				policyName: "TENANT_TRAFFIC",
				limit: 50,
				windowMs: 1000,
				burst: 200,
				reason: "Launch",
				expiresAt: 1_790_812_800_000,
				setByUserId: TENANT,
				createdAt: 0,
				updatedAt: 0,
				isDeleted: false,
				deletedAt: null,
			},
		];
		renderView();

		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Lift penalty" }));
			fireEvent.click(screen.getByRole("button", { name: "Remove" }));
			await Promise.resolve();
		});
		expect(saved).toHaveBeenCalledWith({ title: "Penalty lifted" });
		expect(saved).toHaveBeenCalledWith(expect.objectContaining({ title: "Override removed" }));

		state.failing = true;
		fireEvent.click(screen.getByRole("button", { name: "Lift penalty" }));
		fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not lift the penalty" }));
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not remove the override" }));
	});
});
