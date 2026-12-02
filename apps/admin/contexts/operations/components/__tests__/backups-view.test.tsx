// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { OpsBackupListSchema, OpsBackupSchema, type OpsBackup, type OpsBackupList } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BackupsView } from "@/contexts/operations/components/backups-view";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { OPS_FIXTURE_NOW } from "@/testing/ops-fixtures";

interface MutationOptions {
	readonly onSuccess: (result: { readonly data: { readonly url: string; readonly fileName: string } }) => void | Promise<void>;
	readonly onError: (error: Error) => void;
}

interface RefetchOptions {
	readonly refetchInterval: (query: { readonly state: { readonly data: { readonly data: OpsBackupList } | undefined } }) => number;
}

interface ViewState {
	list: OpsBackupList | undefined;
	failures: Map<string, Error>;
	readonly calls: Map<string, object[]>;
	readonly intervals: number[];
	/** The mutations still on their way, by name. */
	readonly pending: Set<string>;
}

const state = vi.hoisted((): ViewState => ({
	list: undefined,
	failures: new Map<string, Error>(),
	calls: new Map<string, object[]>(),
	intervals: [],
	pending: new Set<string>(),
}));
const { downloaded } = vi.hoisted(() => ({ downloaded: vi.fn<(url: string, fileName: string) => void>() }));

vi.mock("@workspace/client/lib/storage/browser-download", () => ({ triggerBrowserDownload: downloaded }));

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: state.pending.has(name),
		mutate: (input: object): void => {
			state.calls.set(name, [...(state.calls.get(name) ?? []), input]);
			const failure = state.failures.get(name);
			if (failure !== undefined) {
				options.onError(failure);
				return;
			}
			void options.onSuccess({ data: { url: "https://storage.example/backup.dump", fileName: "backup-2026-11-20.dump" } });
		},
	});
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			operations: {
				backups: {
					useQuery: (_input: undefined, options: RefetchOptions): object => {
						state.intervals.push(options.refetchInterval({ state: { data: state.list === undefined ? undefined : { data: state.list } } }));
						return { data: state.list === undefined ? undefined : { data: state.list }, isLoading: state.list === undefined };
					},
				},
				createBackup: { useMutation: mutation("create") },
				backupSchedule: { useMutation: mutation("schedule") },
				pinBackup: { useMutation: mutation("pin") },
				deleteBackup: { useMutation: mutation("delete") },
				backupDownload: { useMutation: mutation("download") },
			},
		},
	}),
}));

function backup(fields: Partial<OpsBackup> = {}): OpsBackup {
	return OpsBackupSchema.parse({
		id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2d01",
		status: "SUCCEEDED",
		trigger: "SCHEDULED",
		requestedByName: null,
		createdAt: OPS_FIXTURE_NOW,
		startedAt: OPS_FIXTURE_NOW,
		finishedAt: OPS_FIXTURE_NOW + 60_000,
		sizeBytes: 52_428_800,
		checksum: "a1b2c3d4e5f6a7b8c9d0e1f2",
		pgDumpVersion: "pg_dump 17.2",
		serverVersion: "17.2",
		pinned: true,
		error: null,
		...fields,
	});
}

const RUNNING = backup({
	id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2d02",
	status: "RUNNING",
	trigger: "MANUAL",
	requestedByName: "Ada",
	finishedAt: null,
	sizeBytes: null,
	checksum: null,
	pgDumpVersion: null,
	pinned: false,
});
const FAILED = backup({
	id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2d03",
	status: "FAILED",
	trigger: "MANUAL",
	requestedByName: null,
	error: "pg_dump exited with 1",
	pinned: false,
});

function list(fields: Partial<OpsBackupList> = {}): OpsBackupList {
	return OpsBackupListSchema.parse({
		backups: [backup(), FAILED],
		restoreDrills: [
			{
				id: "drill-1",
				backupId: "b1",
				startedAt: OPS_FIXTURE_NOW,
				finishedAt: OPS_FIXTURE_NOW,
				outcome: "PASSED",
				tablesChecked: 80,
				rowsRestored: 12_345,
				failures: [],
				migration: "20261120_x",
			},
			{
				id: "drill-2",
				backupId: "b2",
				startedAt: OPS_FIXTURE_NOW,
				finishedAt: OPS_FIXTURE_NOW,
				outcome: "FAILED",
				tablesChecked: 80,
				rowsRestored: 0,
				failures: ["RLS missing on Reward"],
				migration: null,
			},
		],
		restoreDrillConfigured: true,
		schedule: { backupHour: 3, retentionDays: 14 },
		timeZone: "Asia/Kuala_Lumpur",
		nextScheduledAt: OPS_FIXTURE_NOW + 3_600_000,
		storageConfigured: true,
		...fields,
	});
}

function renderView(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<BackupsView />
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

function calls(name: string): readonly object[] {
	return state.calls.get(name) ?? [];
}

async function rowAction(rowIndex: number, action: RegExp): Promise<void> {
	fireEvent.click(screen.getAllByRole("button", { name: "Open row menu" }).at(rowIndex) ?? document.body);
	fireEvent.click(await screen.findByRole("menuitem", { name: action }));
}

beforeEach((): void => {
	state.list = list();
	state.failures = new Map<string, Error>();
	state.calls.clear();
	state.intervals.length = 0;
	state.pending.clear();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("BackupsView", () => {
	installJsdomUiShims();

	it("lists the backups, the schedule and the restore drills, polling slowly while nothing runs", () => {
		renderView();

		expect(state.intervals.at(-1)).toBe(60_000);
		const table = screen.getByRole("table");
		expect(within(table).getByText("Daily backup")).toBeTruthy();
		expect(within(table).getByText("By an operator")).toBeTruthy();
		expect(within(table).getByText("pg_dump exited with 1")).toBeTruthy();
		expect(within(table).getAllByText("sha256 a1b2c3d4e5f6…")).toHaveLength(2);
		expect(within(table).getByLabelText("Pinned")).toBeTruthy();
		expect(screen.getByText(/A backup runs every day at this hour \(Asia\/Kuala_Lumpur\)/u)).toBeTruthy();
		expect(screen.getByText("RLS missing on Reward")).toBeTruthy();
		expect(screen.getByText(/80 tables, 12,345 rows, migration 20261120_x/u)).toBeTruthy();
	});

	it("backs up now, and says why a backup could not start", () => {
		const failed = vi.spyOn(toastMessage, "error");
		renderView();

		fireEvent.click(screen.getByRole("button", { name: /Back up now/u }));
		expect(calls("create")).toHaveLength(1);

		state.failures.set("create", new ApiError({ message: "busy", error: "CONFLICT", statusCode: 409 }));
		fireEvent.click(screen.getByRole("button", { name: /Back up now/u }));
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not start a backup" }));
	});

	it("polls quickly and holds the button while a backup runs", () => {
		state.list = list({ backups: [RUNNING] });
		renderView();

		expect(state.intervals.at(-1)).toBe(3_000);
		expect(screen.getByRole("button", { name: /Backup in progress…/u }).hasAttribute("disabled")).toBe(true);
		expect(within(screen.getByRole("table")).getByText("By Ada")).toBeTruthy();
	});

	it("says when backups or drills are not set up here, and when no drill has run", () => {
		state.list = list({ storageConfigured: false, restoreDrillConfigured: false, backups: [] });
		renderView();
		expect(screen.getByText("Backups are not set up here")).toBeTruthy();
		expect(screen.getByRole("button", { name: /Back up now/u }).hasAttribute("disabled")).toBe(true);
		expect(screen.getByText(/Not set up here: set RESTORE_DRILL_DATABASE_URL/u)).toBeTruthy();
		cleanup();

		state.list = list({ restoreDrills: [] });
		renderView();
		expect(screen.getByText("No drill has run yet. The first one runs within the hour.")).toBeTruthy();
	});

	it("saves the schedule, and says why it could not", () => {
		const failed = vi.spyOn(toastMessage, "error");
		renderView();

		fireEvent.change(screen.getByLabelText("Hour"), { target: { value: "4" } });
		fireEvent.change(screen.getByLabelText("Keep for (days)"), { target: { value: "30" } });
		fireEvent.click(screen.getByRole("button", { name: "Save schedule" }));
		expect(calls("schedule")).toEqual([{ backupHour: 4, retentionDays: 30 }]);

		state.failures.set("schedule", new ApiError({ message: "no", error: "BAD_REQUEST", statusCode: 400 }));
		fireEvent.click(screen.getByRole("button", { name: "Save schedule" }));
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save the schedule" }));
	});

	it("says it is saving, and takes no second press, while the schedule saves", () => {
		state.pending.add("schedule");
		renderView();

		expect(screen.getByRole("button", { name: "Saving…" }).hasAttribute("disabled")).toBe(true);
	});

	it("saves a finished backup's file under its own name", async () => {
		renderView();

		await rowAction(0, /Download/u);

		expect(downloaded).toHaveBeenCalledWith("https://storage.example/backup.dump", "backup-2026-11-20.dump");
	});

	it("pins, unpins and deletes finished backups, confirming the delete", async () => {
		vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
		renderView();

		await rowAction(0, /Pin or unpin/u);
		expect(calls("pin")).toEqual([{ backupId: backup().id, pinned: false }]);
		await rowAction(1, /Pin or unpin/u);
		expect(calls("pin")).toEqual([
			{ backupId: backup().id, pinned: false },
			{ backupId: FAILED.id, pinned: true },
		]);

		await rowAction(1, /Delete/u);
		expect(calls("delete")).toEqual([]);
		await rowAction(1, /Delete/u);
		expect(calls("delete")).toEqual([{ backupId: FAILED.id }]);
	});

	it("refuses to download or delete a backup that has not finished", async () => {
		const refused = vi.spyOn(toastMessage, "error");
		state.list = list({ backups: [RUNNING] });
		renderView();

		await rowAction(0, /Download/u);
		expect(refused).toHaveBeenCalledWith({ title: "Only a finished backup can be downloaded" });
		await rowAction(0, /Delete/u);
		expect(refused).toHaveBeenCalledWith({ title: "A backup can be deleted once it has finished" });
		expect(calls("download")).toEqual([]);
		expect(calls("delete")).toEqual([]);
	});

	it("asks for a fresh second factor when a download needs one, and reports failed pins and deletes", async () => {
		const failed = vi.spyOn(toastMessage, "error");
		vi.spyOn(window, "confirm").mockReturnValue(true);
		state.failures.set("download", new ApiError({ message: "step up", error: "MFA_STEP_UP_REQUIRED", statusCode: 403 }));
		state.failures.set("pin", new ApiError({ message: "no", error: "CONFLICT", statusCode: 409 }));
		state.failures.set("delete", new ApiError({ message: "no", error: "CONFLICT", statusCode: 409 }));
		renderView();

		await rowAction(0, /Download/u);
		expect(calls("download")).toEqual([{ backupId: backup().id }]);
		const [downloadFailure] = failed.mock.lastCall ?? [];
		expect(downloadFailure?.title).toBe("Could not download the backup");
		expect(downloadFailure?.description).toContain("authenticator");
		await rowAction(0, /Pin or unpin/u);
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not change the pin" }));
		await rowAction(0, /Delete/u);
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not delete the backup" }));
	});

	it("shows only the table, loading, before the first answer", () => {
		state.list = undefined;
		renderView();

		expect(screen.queryByRole("button", { name: "Save schedule" })).toBeNull();
		expect(screen.queryByText("Restore drills")).toBeNull();
	});
});
