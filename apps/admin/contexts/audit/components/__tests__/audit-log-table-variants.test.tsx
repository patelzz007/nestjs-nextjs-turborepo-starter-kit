// @vitest-environment jsdom
// The audit log's other shapes: every kind of entry as a phone-width card, the desktop cells' sparse variants, and
// the column filters reaching the URL. (audit-log-table.test.tsx covers the desktop table, the drawers and paging.)
import { act, cleanup, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { listFilterKey } from "@workspace/client/lib/url-state/list-url-state";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { ApiPaginatedMetaSchema, AuditTrailBackgroundEntrySchema, AuditTrailRequestEntrySchema, type AuditTrailEntry } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";

import AuditLogView from "../audit-log-table";

interface ViewState {
	rows: readonly AuditTrailEntry[];
	onFilterChange: ((filterKey: string, value: string | null) => void) | undefined;
}

const state = vi.hoisted((): ViewState => ({ rows: [], onFilterChange: undefined }));

function SavedViewsMenuStub(): React.JSX.Element {
	return <span>saved views</span>;
}

vi.mock("@/contexts/saved-views", () => ({ SavedViewsMenu: SavedViewsMenuStub }));
vi.mock("@/contexts/notifications/lib/audit-trail-live", () => ({ useAuditTrailLive: (): string => "open" }));
// The real paging, with the column-filter handler kept so a test can choose a filter as the table's menu would.
vi.mock("@/lib/data-table/use-url-list-paging", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/data-table/use-url-list-paging")>();
	return {
		...actual,
		useUrlListPaging: <TData extends object, TField extends string>(
			options: UrlListPagingOptions<TData, TField>,
		): ReturnType<typeof actual.useUrlListPaging<TData, TField>> => {
			state.onFilterChange = options.onFilterChange;
			return actual.useUrlListPaging(options);
		},
	};
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			auditTrail: {
				list: {
					useQuery: (): object => ({
						data: {
							data: state.rows,
							meta: ApiPaginatedMetaSchema.parse({
								correlationId: "t",
								timestamp: 0,
								limit: 50,
								total: state.rows.length,
								page: 1,
								totalPages: 1,
								nextCursor: null,
								hasNext: false,
								hasPrevious: false,
							}),
						},
						isLoading: false,
						isFetching: false,
						error: null,
						refetch: (): Promise<void> => Promise.resolve(),
					}),
				},
			},
			auditLogs: { detail: { useQuery: (): object => ({ data: undefined, isLoading: false }) } },
			dataChanges: {
				detail: { useQuery: (): object => ({ data: undefined, isLoading: false }) },
				list: { useQuery: (): object => ({ data: { data: [] }, isLoading: false, isError: false }) },
			},
		},
	}),
}));

const REQUEST_BASE = {
	kind: "REQUEST",
	changeCount: 0,
	changedTables: [],
	correlationId: "corr-1",
	occurredAt: 1_790_000_000_000,
	completedAt: 1_790_000_000_042,
	durationMs: 42,
	method: "GET",
	endpoint: "/api/v1/rewards",
	path: "/api/v1/rewards",
	outcome: "SUCCEEDED",
	responseStatus: 200,
	errorCode: null,
	authMethod: "API_KEY",
	actor: null,
	impersonator: null,
	apiKeyId: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b3a01",
	terminalId: null,
	tenant: { id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b3a09", name: null },
	locationId: null,
	ipAddress: null,
	userAgent: null,
	browserName: null,
	browserVersion: null,
	osName: null,
	osVersion: null,
	deviceType: null,
	deviceModel: null,
	ipVersion: null,
	ipScope: null,
	geoCountry: null,
	geoRegion: null,
	geoCity: null,
	geoTimeZone: null,
	clientType: null,
};

const API_KEY_READ = AuditTrailRequestEntrySchema.parse({ ...REQUEST_BASE, id: "11111111-1111-4111-8111-111111111111" });
const ANONYMOUS_WRITE = AuditTrailRequestEntrySchema.parse({
	...REQUEST_BASE,
	id: "22222222-2222-4222-8222-222222222222",
	method: "POST",
	endpoint: "/api/v1/auth/login",
	outcome: "FAILED",
	responseStatus: 401,
	errorCode: "INVALID_CREDENTIALS",
	authMethod: null,
	apiKeyId: null,
	tenant: null,
	ipAddress: "198.51.100.7",
	geoCountry: "SG",
	changeCount: 2,
	changedTables: ["sessions"],
});
const ACTOR_WRITE = AuditTrailRequestEntrySchema.parse({
	...REQUEST_BASE,
	id: "33333333-3333-4333-8333-333333333333",
	actor: { id: "a1", email: null, fullName: null },
	apiKeyId: null,
});

const BACKGROUND_BASE = {
	kind: "BACKGROUND",
	occurredAt: 1_790_000_100_000,
	actorKind: "SYSTEM",
	actor: null,
	tenant: null,
	apiKeyId: null,
	systemOperation: "queue.email.send",
	correlationId: "job-1",
	databaseRole: "app_runtime",
	operation: "UPDATE",
	rowId: "email-1",
	changeCount: 1,
	changedTables: ["email_jobs"],
};

const ONE_ROW_JOB = AuditTrailBackgroundEntrySchema.parse({ ...BACKGROUND_BASE, id: "44444444-4444-4444-8444-444444444444" });
const WHOLE_TABLE = AuditTrailBackgroundEntrySchema.parse({
	...BACKGROUND_BASE,
	id: "55555555-5555-4555-8555-555555555555",
	rowId: null,
	systemOperation: null,
	actorKind: "UNATTRIBUTED",
});
const ACTOR_JOB = AuditTrailBackgroundEntrySchema.parse({
	...BACKGROUND_BASE,
	id: "66666666-6666-4666-8666-666666666666",
	actor: { id: "a2", email: "ops@example.com", fullName: "Ops" },
	changeCount: 4,
	changedTables: ["rewards", "claims"],
});

/** The select-filter columns, in the order the test chooses them. */
const FILTER_COLUMNS: readonly string[] = ["kind", "outcome", "method", "authMethod", "deviceType", "ipScope", "actorKind"];

const EVERY_KIND: readonly AuditTrailEntry[] = [API_KEY_READ, ANONYMOUS_WRITE, ACTOR_WRITE, ONE_ROW_JOB, WHOLE_TABLE, ACTOR_JOB];

function useMobileViewport(): void {
	vi.stubGlobal("matchMedia", (query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
		matches: query.includes("max-width"),
		media: query,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/audit-logs");
	state.rows = EVERY_KIND;
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("AuditLogView on a phone", () => {
	it("draws each kind of entry as a card: who or what made it, the error and the rows it changed", () => {
		useMobileViewport();
		render(<AuditLogView />, { wrapper: ClientTestProviders });

		expect(screen.getAllByText("GET /api/v1/rewards").length).toBe(2);
		expect(screen.getAllByText("API key").length).toBeGreaterThan(0);
		expect(screen.getByText("Anonymous")).toBeTruthy();
		expect(screen.getByText("INVALID_CREDENTIALS")).toBeTruthy();
		expect(screen.getByText("2 · sessions")).toBeTruthy();
		expect(screen.getAllByText("Database write").length).toBe(3);
		expect(screen.getByText("ops@example.com")).toBeTruthy();
		expect(screen.getByText("queue.email.send")).toBeTruthy();
	});
});

describe("AuditLogView on a desktop", () => {
	it("shows sparse requests and every shape of background write", () => {
		render(<AuditLogView />, { wrapper: ClientTestProviders });

		expect(screen.getByText("whole table")).toBeTruthy();
		expect(screen.getByText("Database write · 4 rows")).toBeTruthy();
		expect(screen.getAllByText("Committed").length).toBe(3);
		expect(screen.getAllByText("0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b3a09").length).toBeGreaterThan(0);
	});

	it("puts every column filter in the URL, and drops one cleared back to all", async () => {
		render(<AuditLogView />, { wrapper: ClientTestProviders });
		const choose = state.onFilterChange;
		if (choose === undefined) {
			throw new Error("the table took no filter handler");
		}

		act((): void => {
			choose("kind", "BACKGROUND");
			choose("outcome", "FAILED");
			choose("method", "POST");
			choose("authMethod", "API_KEY");
			choose("deviceType", "MOBILE");
			choose("ipScope", "PRIVATE");
			choose("actorKind", "SYSTEM");
			choose("unknown", "anything");
		});
		await flushUrlUpdates();

		const params = new URLSearchParams(window.location.search);
		expect(FILTER_COLUMNS.map((column: string): string | null => params.get(listFilterKey(column)))).toEqual([
			"BACKGROUND",
			"FAILED",
			"POST",
			"API_KEY",
			"MOBILE",
			"PRIVATE",
			"SYSTEM",
		]);

		act((): void => {
			choose("kind", null);
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get(listFilterKey("kind"))).toBeNull();
	});
});
