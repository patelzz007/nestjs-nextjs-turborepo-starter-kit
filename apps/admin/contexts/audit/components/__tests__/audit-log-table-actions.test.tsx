// @vitest-environment jsdom
// The audit log page's own actions. Closing a record's or a row change's drawer takes its id out of the URL. Typing
// in the search writes it to the URL (back to page 1); clearing the filters empties them; Refresh asks for the page
// again. A request that changed one row says "1 row", and a country code with no flag is shown as the code.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { ApiPaginatedMetaSchema, AuditTrailRequestEntrySchema, type AuditTrailRequestEntry } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AuditLogView from "../audit-log-table";

const { listQuery, detailQuery, changeQuery, changesQuery, refetch } = vi.hoisted(() => ({
	listQuery: vi.fn(),
	detailQuery: vi.fn(),
	changeQuery: vi.fn(),
	changesQuery: vi.fn(),
	refetch: vi.fn<() => Promise<void>>(),
}));

function SavedViewsMenuStub(): React.JSX.Element {
	return <span>saved views</span>;
}

vi.mock("@/contexts/saved-views", () => ({ SavedViewsMenu: SavedViewsMenuStub }));
vi.mock("@/contexts/notifications/lib/audit-trail-live", () => ({ useAuditTrailLive: (): string => "open" }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			auditTrail: { list: { useQuery: listQuery } },
			auditLogs: { detail: { useQuery: detailQuery } },
			dataChanges: { detail: { useQuery: changeQuery }, list: { useQuery: changesQuery } },
		},
	}),
}));

const PATH = "/audit-logs";
const RECORD_ID = "55555555-5555-4555-8555-555555555555";
const CHANGE_ID = "88888888-8888-4888-8888-888888888888";
const META = ApiPaginatedMetaSchema.parse({
	correlationId: "test",
	timestamp: 1_790_000_000_000,
	limit: 50,
	total: 1,
	page: 1,
	totalPages: 1,
	nextCursor: null,
	hasNext: false,
	hasPrevious: false,
});
const ROW: AuditTrailRequestEntry = AuditTrailRequestEntrySchema.parse({
	kind: "REQUEST",
	changeCount: 1,
	changedTables: ["User"],
	id: RECORD_ID,
	correlationId: "corr-1",
	occurredAt: 1_790_000_000_000,
	completedAt: 1_790_000_000_042,
	durationMs: 42,
	method: "PATCH",
	endpoint: "/api/v1/auth/profile",
	path: "/api/v1/auth/profile",
	outcome: "SUCCEEDED",
	responseStatus: 200,
	errorCode: null,
	authMethod: "SESSION_COOKIE",
	actor: null,
	impersonator: null,
	apiKeyId: null,
	terminalId: null,
	tenant: null,
	locationId: null,
	ipAddress: "203.0.113.24",
	userAgent: null,
	browserName: null,
	browserVersion: null,
	osName: null,
	osVersion: null,
	deviceType: null,
	deviceModel: null,
	ipVersion: 4,
	ipScope: null,
	geoCountry: "MY",
	geoRegion: null,
	geoCity: "Kuala Lumpur",
	geoTimeZone: null,
	clientType: "admin",
});
/** A country the flag helper cannot draw (not two letters): the code stands in for the flag. */
const UNFLAGGED_ROW: AuditTrailRequestEntry = { ...ROW, geoCountry: "EU1" };

function listResult(rows: readonly AuditTrailRequestEntry[]): object {
	return { data: { data: rows, meta: META }, isLoading: false, isFetching: false, error: null, refetch };
}

beforeEach((): void => {
	window.history.replaceState(null, "", PATH);
	refetch.mockResolvedValue(undefined);
	listQuery.mockReturnValue(listResult([ROW]));
	detailQuery.mockReturnValue({ data: undefined, isLoading: false });
	changeQuery.mockReturnValue({ data: undefined, isLoading: false });
	changesQuery.mockReturnValue({ data: { data: [] }, isLoading: false, isError: false });
});

afterEach((): void => {
	cleanup();
	listQuery.mockReset();
	detailQuery.mockReset();
	changeQuery.mockReset();
	changesQuery.mockReset();
	refetch.mockReset();
});

describe("AuditLogView actions", () => {
	it("says one changed row in the singular, and shows a code that has no flag", () => {
		listQuery.mockReturnValue(listResult([ROW, { ...UNFLAGGED_ROW, id: "66666666-6666-4666-8666-666666666666" }]));
		render(<AuditLogView />, { wrapper: ClientTestProviders });

		expect(screen.getAllByText("Changed 1 row in User").length).toBeGreaterThan(0);
		expect(screen.getAllByText(/^EU1 Kuala Lumpur$/u).length).toBeGreaterThan(0);
	});

	it("takes a closed record's id out of the URL", async () => {
		window.history.replaceState(null, "", `${PATH}?record=${RECORD_ID}`);
		render(<AuditLogView />, { wrapper: ClientTestProviders });

		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		await flushUrlUpdates();
		expect(window.location.search).toBe("");
	});

	it("takes a closed row change's id out of the URL", async () => {
		window.history.replaceState(null, "", `${PATH}?change=${CHANGE_ID}`);
		render(<AuditLogView />, { wrapper: ClientTestProviders });

		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		await flushUrlUpdates();
		expect(window.location.search).toBe("");
	});

	it("writes the search to the URL, back on page 1", async () => {
		window.history.replaceState(null, "", `${PATH}?page=2`);
		render(<AuditLogView />, { wrapper: ClientTestProviders });

		fireEvent.change(screen.getByLabelText("Search audit log"), { target: { value: "ada" } });
		await waitFor(async (): Promise<void> => {
			await flushUrlUpdates();
			expect(window.location.search).toBe("?search=ada");
		});
	});

	it("clears the filters", async () => {
		window.history.replaceState(null, "", `${PATH}?filter[outcome]=FAILED`);
		listQuery.mockReturnValue(listResult([]));
		render(<AuditLogView />, { wrapper: ClientTestProviders });

		fireEvent.click(screen.getByRole("button", { name: /clear filters/iu }));
		await flushUrlUpdates();
		expect(window.location.search).toBe("");
	});

	it("asks for the page again on Refresh", () => {
		render(<AuditLogView />, { wrapper: ClientTestProviders });

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
		});
		expect(refetch).toHaveBeenCalledTimes(1);
	});
});
