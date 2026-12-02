// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import type { OpsOverview, OpsServerCredentials } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import { chooseOption } from "@workspace/ui/testing/select";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dependencySummary, OperationsOverview } from "@/contexts/operations/components/operations-overview";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { opsAlert, opsDependencies, opsInstance, OPS_FIXTURE_NOW, quietDependencies, serverDetail, serverHistory, serverSummary } from "@/testing/ops-fixtures";

interface RegisterOptions {
	readonly onSuccess: (result: { readonly data: OpsServerCredentials }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface OverviewState {
	overview: OpsOverview | undefined;
	isError: boolean;
	isSuperAdmin: boolean;
	history: object | undefined;
	registerFailure: Error | null;
	readonly registered: object[];
	/** Whether a registration is on its way. */
	registering: boolean;
}

const state = vi.hoisted((): OverviewState => ({
	overview: undefined,
	isError: false,
	isSuperAdmin: false,
	history: undefined,
	registerFailure: null,
	registered: [],
	registering: false,
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		user: { isSuperAdmin: state.isSuperAdmin },
		isLoading: false,
		api: {
			operations: {
				overview: { useQuery: (): object => ({ data: state.overview === undefined ? undefined : { data: state.overview }, isError: state.isError }) },
				serverHistory: { useQuery: (): object => ({ data: state.history === undefined ? undefined : { data: state.history }, isLoading: state.history === undefined }) },
				registerServer: {
					useMutation: (options: RegisterOptions): object => ({
						isPending: state.registering,
						mutate: (input: object): void => {
							state.registered.push(input);
							if (state.registerFailure !== null) {
								options.onError(state.registerFailure);
								return;
							}
							void options.onSuccess({
								data: { server: serverDetail({ name: "web-02" }), agentToken: "ops_secret_token", installCommand: "curl https://ops.example/install | sh" },
							});
						},
					}),
				},
			},
		},
	}),
}));

function overview(fields: Partial<OpsOverview> = {}): OpsOverview {
	return { servers: [serverSummary()], instances: [opsInstance()], dependencies: [...opsDependencies()], openAlerts: [], cloudProviders: ["DIGITALOCEAN"], ...fields };
}

function renderOverview(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<OperationsOverview />
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

beforeEach((): void => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(OPS_FIXTURE_NOW);
	state.overview = overview();
	state.isError = false;
	state.isSuperAdmin = false;
	state.history = serverHistory(30);
	state.registerFailure = null;
	state.registered.length = 0;
	state.registering = false;
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("dependencySummary", () => {
	it("sums up each dependency in a line, or says it is unused or silent", () => {
		expect(opsDependencies().map(dependencySummary)).toEqual([
			"12/100 connections · 2.0 GB · cache hit 99%",
			"64.0 MB used · 8 clients · 250 ops/s",
			"1 queues · 3 waiting · 3 failed",
			"1 broker · lag not measured",
			"Not accepting connections",
			"1/2 public addresses answering",
		]);
		expect(quietDependencies().map(dependencySummary)).toEqual([
			"Not used by this deployment",
			"connect ECONNREFUSED",
			"No answer",
			"3 brokers · lag 7",
			"Accepting connections",
		]);
	});
});

describe("OperationsOverview", () => {
	installJsdomUiShims();

	it("says it is loading, or that the servers could not be loaded", () => {
		state.overview = undefined;
		renderOverview();
		expect(screen.getByText("Loading…")).toBeTruthy();
		cleanup();

		state.isError = true;
		renderOverview();
		expect(screen.getByText("The servers could not be loaded.")).toBeTruthy();
	});

	it("shows each server's live figures and CPU history, every instance and every dependency", () => {
		renderOverview();

		expect(screen.getByRole("heading", { level: 2, name: "web-01" })).toBeTruthy();
		expect(screen.getByText("Server details").closest("a")?.getAttribute("href")).toContain("/operations/servers/");
		expect(screen.getByText("api")).toBeTruthy();
		expect(screen.getByText("PostgreSQL")).toBeTruthy();
		expect(screen.getAllByText("answered in 3 ms").length).toBe(5);
		expect(screen.queryByRole("button", { name: "Register server" })).toBeNull();
	});

	it("switches the CPU history's range, and says when a range has no history yet", () => {
		state.history = serverHistory(1);
		renderOverview();

		expect(screen.getByText("No history in this range yet.")).toBeTruthy();
		fireEvent.click(screen.getByRole("tab", { name: "7d" }));
		expect(screen.getByRole("tab", { name: "7d" }).getAttribute("aria-selected")).toBe("true");
	});

	it("says when no server, instance or dependency check exists yet, and lists open alerts", () => {
		state.overview = overview({ servers: [], instances: [], dependencies: [], openAlerts: [opsAlert()] });
		renderOverview();

		expect(screen.getByText("No servers yet")).toBeTruthy();
		expect(screen.getByText("No instance has reported yet")).toBeTruthy();
		expect(screen.getByText("The first check runs within a minute of the API starting.")).toBeTruthy();
		expect(screen.getByText("1 open alert")).toBeTruthy();
		expect(screen.getByText(/CPU above 90% for 5 minutes · since/u)).toBeTruthy();
	});

	it("shows a server that has not reported yet", () => {
		state.overview = overview({ servers: [serverSummary({ hostname: null, live: null, lastSeenAt: null, health: "UNKNOWN" })] });
		state.history = undefined;
		renderOverview();

		expect(screen.getByText(/agent not reporting yet/u)).toBeTruthy();
		expect(screen.getAllByText("Not reporting").length).toBeGreaterThan(0);
	});

	it("registers a cloud server for a super admin, then shows its agent's token once", async () => {
		state.isSuperAdmin = true;
		renderOverview();

		fireEvent.click(screen.getByRole("button", { name: "Register server" }));
		const dialog = screen.getByRole("dialog");
		expect(within(dialog).getByRole("button", { name: "Register server" }).hasAttribute("disabled")).toBe(true);
		fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "web-02" } });
		fireEvent.change(within(dialog).getByLabelText("DigitalOcean server id (optional)"), { target: { value: " 998877 " } });
		fireEvent.click(within(dialog).getByRole("button", { name: "Register server" }));

		expect(state.registered).toEqual([{ name: "web-02", provider: "DIGITALOCEAN", providerServerId: "998877" }]);
		await waitFor((): void => {
			expect(screen.getByText("Agent token for web-02")).toBeTruthy();
		});
	});

	it("registers a server elsewhere without a provider id, and closes on Cancel", async () => {
		state.isSuperAdmin = true;
		// Refused, so the form stays open to be cancelled.
		state.registerFailure = new ApiError({ message: "Not now", error: "SERVICE_UNAVAILABLE", statusCode: 503 });
		renderOverview();

		fireEvent.click(screen.getByRole("button", { name: "Register server" }));
		await chooseOption("Where it runs", "This computer");
		expect(screen.queryByLabelText(/server id \(optional\)/u)).toBeNull();
		fireEvent.change(screen.getByLabelText("Name"), { target: { value: "laptop" } });
		fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Register server" }));
		expect(state.registered).toEqual([{ name: "laptop", provider: "LOCAL", providerServerId: null }]);

		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		await waitFor((): void => {
			expect(screen.queryByText("Register a server")).toBeNull();
		});
	});

	it("marks a dependency this deployment does not use as not used", () => {
		state.overview = overview({ dependencies: [...quietDependencies()] });
		renderOverview();

		expect(screen.getByText("Not used")).toBeTruthy();
	});

	it("says it is registering, and takes no second press, while a server registers", () => {
		state.isSuperAdmin = true;
		state.registering = true;
		renderOverview();

		fireEvent.click(screen.getByRole("button", { name: "Register server" }));
		fireEvent.change(screen.getByLabelText("Name"), { target: { value: "web-03" } });

		expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Registering…" }).hasAttribute("disabled")).toBe(true);
	});

	it("says why a server could not be registered", () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.isSuperAdmin = true;
		state.registerFailure = new ApiError({ message: "That name is taken", error: "CONFLICT", statusCode: 409 });
		renderOverview();

		fireEvent.click(screen.getByRole("button", { name: "Register server" }));
		fireEvent.change(screen.getByLabelText("Name"), { target: { value: "web-01" } });
		fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Register server" }));

		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not register the server" }));
		expect(screen.getByText("Register a server")).toBeTruthy();
	});
});
