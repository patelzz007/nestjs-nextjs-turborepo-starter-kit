// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { OPS_ALERT_RECIPIENT_LIMIT, OPS_DEFAULT_ALERT_SETTINGS, type OpsAlert } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OpsAlertsView } from "@/contexts/operations/components/ops-alerts-view";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { opsAlert, OPS_FIXTURE_NOW } from "@/testing/ops-fixtures";

interface MutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface ViewState {
	alerts: readonly OpsAlert[] | undefined;
	isSuperAdmin: boolean;
	saveFails: boolean;
	readonly statuses: string[];
	readonly saved: object[];
	/** Whether a settings save is on its way. */
	saving: boolean;
}

const state = vi.hoisted((): ViewState => ({ alerts: undefined, isSuperAdmin: false, saveFails: false, statuses: [], saved: [], saving: false }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		user: { isSuperAdmin: state.isSuperAdmin },
		isLoading: false,
		api: {
			operations: {
				alerts: {
					useQuery: (input: { readonly status: string }): object => {
						state.statuses.push(input.status);
						return { data: state.alerts === undefined ? undefined : { data: { alerts: state.alerts } }, isLoading: state.alerts === undefined, isError: false };
					},
				},
				alertSettings: { useQuery: (): object => ({ data: { data: { ...OPS_DEFAULT_ALERT_SETTINGS, extraRecipients: ["ops@example.com"] } } }) },
				updateAlertSettings: {
					useMutation: (options: MutationOptions): object => ({
						isPending: state.saving,
						mutate: (input: object): void => {
							state.saved.push(input);
							if (state.saveFails) {
								options.onError(new ApiError({ message: "bad", error: "BAD_REQUEST", statusCode: 400 }));
								return;
							}
							void options.onSuccess();
						},
					}),
				},
			},
		},
	}),
}));

function renderView(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<OpsAlertsView />
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

beforeEach((): void => {
	state.alerts = [
		opsAlert(),
		opsAlert({ id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2b02", rule: "DISK_HIGH", message: "Disk 91% full", resolvedAt: OPS_FIXTURE_NOW, peakValue: null }),
	];
	state.isSuperAdmin = false;
	state.saveFails = false;
	state.saving = false;
	state.statuses.length = 0;
	state.saved.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("OpsAlertsView", () => {
	installJsdomUiShims();

	it("lists open and resolved alerts with their rule and peak, and filters by state", () => {
		renderView();

		const table = screen.getByRole("table");
		expect(within(table).getByText("CPU high")).toBeTruthy();
		expect(within(table).getByText("Disk almost full")).toBeTruthy();
		expect(within(table).getByText("Open")).toBeTruthy();
		expect(within(table).getByText("97")).toBeTruthy();
		expect(screen.queryByText("Alert settings")).toBeNull();

		fireEvent.click(screen.getByRole("tab", { name: "Resolved" }));
		expect(state.statuses.at(-1)).toBe("RESOLVED");
	});

	it("lists no rows while the alerts load", () => {
		state.alerts = undefined;
		renderView();

		expect(screen.queryByText("CPU high")).toBeNull();
	});

	it("says it is saving, and takes no second press, while the settings save", () => {
		state.isSuperAdmin = true;
		state.saving = true;
		renderView();

		expect(screen.getByRole("button", { name: "Saving…" }).hasAttribute("disabled")).toBe(true);
	});

	it("says when there are no alerts", () => {
		state.alerts = [];
		renderView();

		expect(screen.getByText("No alerts here")).toBeTruthy();
	});

	it("saves the thresholds and the extra recipients for a super admin, keeping at most the limit", () => {
		const saved = vi.spyOn(toastMessage, "success");
		state.isSuperAdmin = true;
		renderView();

		fireEvent.change(screen.getByLabelText("CPU above"), { target: { value: "85" } });
		fireEvent.change(screen.getByLabelText("for at least"), { target: { value: "10" } });
		fireEvent.change(screen.getByLabelText("Memory above"), { target: { value: "80" } });
		fireEvent.change(screen.getByLabelText("Disk above"), { target: { value: "75" } });
		fireEvent.change(screen.getByLabelText("Silent for"), { target: { value: "3" } });
		fireEvent.change(screen.getByLabelText("Certificate expires within"), { target: { value: "21" } });
		const many = Array.from({ length: OPS_ALERT_RECIPIENT_LIMIT + 2 }, (_unused, index) => `ops${String(index)}@example.com`);
		fireEvent.change(screen.getByLabelText("Also email"), { target: { value: ` ${many.join(" , ")} , ` } });
		fireEvent.click(screen.getByRole("button", { name: "Save alert settings" }));

		expect(state.saved).toEqual([
			{
				cpuPercent: 85,
				cpuSustainMinutes: 10,
				memoryPercent: 80,
				diskPercent: 75,
				silentAfterMinutes: 3,
				tlsWarnDays: 21,
				extraRecipients: many.slice(0, OPS_ALERT_RECIPIENT_LIMIT),
			},
		]);
		expect(saved).toHaveBeenCalledWith({ title: "Alert settings saved" });
	});

	it("says why the settings could not be saved", () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.isSuperAdmin = true;
		state.saveFails = true;
		renderView();

		expect(screen.getByLabelText("Also email")).toHaveProperty("value", "ops@example.com");
		fireEvent.click(screen.getByRole("button", { name: "Save alert settings" }));

		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save the alert settings" }));
	});
});
