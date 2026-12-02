// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import type { OpsServerDetail } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreFill } from "@/contexts/operations/components/core-chart";
import { ServerDetail } from "@/contexts/operations/components/server-detail";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { OPS_FIXTURE_NOW, serverDetail, serverHistory, SERVER_ID } from "@/testing/ops-fixtures";

interface MutationOptions {
	readonly onSuccess: (result: { readonly data: object }) => void | Promise<void>;
	readonly onError: (error: Error) => void;
}

interface DetailState {
	server: OpsServerDetail | undefined;
	isError: boolean;
	isSuperAdmin: boolean;
	failing: ReadonlySet<string>;
	readonly calls: Map<string, object[]>;
	readonly ranges: string[];
	/** Whether the history is still on its first load. */
	historyLoading: boolean;
}

const state = vi.hoisted((): DetailState => ({
	server: undefined,
	isError: false,
	isSuperAdmin: false,
	failing: new Set<string>(),
	calls: new Map<string, object[]>(),
	ranges: [],
	historyLoading: false,
}));
const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: false,
		mutate: (input: object): void => {
			state.calls.set(name, [...(state.calls.get(name) ?? []), input]);
			if (state.failing.has(name)) {
				options.onError(new ApiError({ message: "refused", error: "CONFLICT", statusCode: 409 }));
				return;
			}
			void options.onSuccess({ data: { server: serverDetail(), agentToken: "ops_new_token", installCommand: "curl https://ops.example/install | sh" } });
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
				server: { useQuery: (): object => ({ data: state.server === undefined ? undefined : { data: state.server }, isError: state.isError }) },
				serverHistory: {
					useQuery: (input: { readonly range: string }): object => {
						state.ranges.push(input.range);
						return state.historyLoading ? { data: undefined, isLoading: true } : { data: { data: serverHistory(10) }, isLoading: false };
					},
				},
				rotateServerToken: { useMutation: mutation("rotate") },
				revokeServer: { useMutation: mutation("revoke") },
			},
		},
	}),
}));

function renderDetail(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ServerDetail serverId={SERVER_ID} />
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

function calls(name: string): readonly object[] {
	return state.calls.get(name) ?? [];
}

beforeEach((): void => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(OPS_FIXTURE_NOW);
	state.server = serverDetail();
	state.isError = false;
	state.isSuperAdmin = false;
	state.failing = new Set<string>();
	state.calls.clear();
	state.ranges.length = 0;
	state.historyLoading = false;
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

describe("coreFill", () => {
	it("colours a core by how saturated it is", () => {
		expect(coreFill(10)).toBe("var(--chart-1)");
		expect(coreFill(85)).toBe("var(--warning)");
		expect(coreFill(99)).toBe("var(--destructive)");
	});
});

describe("ServerDetail", () => {
	installJsdomUiShims();

	it("says it is loading, or that the server could not be loaded", () => {
		state.server = undefined;
		renderDetail();
		expect(screen.getByText("Loading…")).toBeTruthy();
		cleanup();

		state.isError = true;
		renderDetail();
		expect(screen.getByText("This server could not be loaded.")).toBeTruthy();
	});

	it("shows the machine, the cloud's view, the live sample and the history", () => {
		renderDetail();

		expect(screen.getByRole("heading", { level: 1, name: "web-01" })).toBeTruthy();
		expect(screen.getByText("ops_ab12…")).toBeTruthy();
		expect(screen.getByText("DigitalOcean's view")).toBeTruthy();
		expect(screen.getByText("sgp1")).toBeTruthy();
		expect(screen.getByText("203.0.113.10")).toBeTruthy();
		expect(screen.getByText(/^Load 0\.80 \/ 0\.60 \/ 0\.50/u)).toBeTruthy();
		expect(screen.getByText("140 processes")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Rotate agent token" })).toBeNull();
	});

	it("shows a server that has not reported, without a cloud view, and says why the cloud's view is missing", () => {
		state.server = serverDetail({ hostname: null, os: null, kernel: null, agentVersion: null, live: null, cloud: null, cloudError: "No DigitalOcean token is configured." });
		renderDetail();

		expect(screen.getByText("The agent has not reported in the last 30 seconds.")).toBeTruthy();
		expect(screen.getByText("No DigitalOcean token is configured.")).toBeTruthy();
		expect(screen.getByText("not reporting yet")).toBeTruthy();
		cleanup();

		state.server = serverDetail({ provider: "LOCAL", providerServerId: null, cloud: null, cloudError: null, live: null });
		renderDetail();
		expect(screen.queryByText(/'s view$/u)).toBeNull();
	});

	it("shows a cloud server with no public address or creation date", () => {
		const base = serverDetail();
		state.server = serverDetail({ cloud: base.cloud === null ? null : { ...base.cloud, publicIpv4: null, createdAt: null } });
		renderDetail();

		expect(screen.getAllByText("—").length).toBeGreaterThan(0);
	});

	it("says the history is loading until it arrives", () => {
		state.historyLoading = true;
		renderDetail();

		expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
	});

	it("switches the history's range", () => {
		renderDetail();

		fireEvent.click(screen.getByRole("tab", { name: "30d" }));

		expect(state.ranges.at(-1)).toBe("30d");
	});

	it("rotates the agent's token for a super admin, showing the new one once", async () => {
		state.isSuperAdmin = true;
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Rotate agent token" }));

		expect(calls("rotate")).toEqual([{ serverId: SERVER_ID }]);
		await waitFor((): void => {
			expect(screen.getByText("Agent token for web-01")).toBeTruthy();
		});

		fireEvent.click(screen.getByRole("button", { name: "Done" }));
		await waitFor((): void => {
			expect(screen.queryByText("Agent token for web-01")).toBeNull();
		});
	});

	it("removes a server only after confirming, then returns to the servers", async () => {
		state.isSuperAdmin = true;
		vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Remove server" }));
		expect(calls("revoke")).toEqual([]);
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Remove server" }));
			await Promise.resolve();
		});

		expect(calls("revoke")).toEqual([{ serverId: SERVER_ID }]);
		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.operations.servers);
		});
	});

	it("says why rotating or removing failed", () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.isSuperAdmin = true;
		state.failing = new Set(["rotate", "revoke"]);
		vi.spyOn(window, "confirm").mockReturnValue(true);
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Rotate agent token" }));
		fireEvent.click(screen.getByRole("button", { name: "Remove server" }));

		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not rotate the token" }));
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not remove the server" }));
		expect(push).not.toHaveBeenCalled();
	});
});
