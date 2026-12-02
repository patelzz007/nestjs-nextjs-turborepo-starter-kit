// @vitest-environment jsdom
// The topbar's session badge wired to `GET /session`: checking while the first answer is on its way, the signed-in
// person with their token's countdown once it arrives, and the real reason when the session has expired. Also the
// view's fallbacks for a person with no name, a failure with no message and a compact pill with no expiry.
import { cleanup, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { epochMs, type SessionStatus } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SessionStatusBadge, SessionStatusView } from "../session-status-badge";

/** Ten minutes from now, so the countdown reads 9m or 10m whatever the clock says. */
const TEN_MINUTES_MS = 600_000;

const { fetchOrThrow, auth } = vi.hoisted(() => {
	const fetchSession = vi.fn<() => Promise<{ readonly data: SessionStatus }>>();
	// One `api` for every render, as the real provider gives: the badge rebuilds its streams when `api` changes.
	return { fetchOrThrow: fetchSession, auth: { api: { auth: { sessionStatus: { fetchOrThrow: fetchSession } } } } };
});

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => auth,
}));

function session(): SessionStatus {
	return {
		userId: "0199a1b2-0000-7000-8000-000000000001",
		email: "admin@example.com",
		fullName: "Alex Morgan",
		expiresAt: epochMs(Date.now() + TEN_MINUTES_MS),
		checkedAt: epochMs(Date.now()),
	};
}

afterEach((): void => {
	cleanup();
	fetchOrThrow.mockReset();
});

describe("SessionStatusBadge", () => {
	it("checks the session, then names the signed-in person with their token's countdown", async () => {
		fetchOrThrow.mockResolvedValue({ data: session() });
		render(<SessionStatusBadge />);

		expect(screen.getByLabelText("Session status: checking")).toBeTruthy();
		expect(await screen.findByLabelText("Session status: verified")).toBeTruthy();
		expect(screen.getByText("Alex Morgan")).toBeTruthy();
		expect(await screen.findByText(/Token expires in (9|10)m/u)).toBeTruthy();
	});

	it("says the session has expired when the API turns it away", async () => {
		fetchOrThrow.mockRejectedValue(new ApiError({ message: "Unauthorized", error: "UNAUTHORIZED", statusCode: 401 }));
		render(<SessionStatusBadge compact />);

		expect(await screen.findByText("Session expired — please log in again")).toBeTruthy();
	});
});

describe("SessionStatusView fallbacks", () => {
	it("reads 'Verified' for a person with no name, and a plain failure with no message", () => {
		render(<SessionStatusView status="ready" email="a@b.com" secondsLeft={60} />);
		expect(screen.getByText("Verified")).toBeTruthy();

		render(<SessionStatusView status="error" />);
		expect(screen.getByText("Session check failed")).toBeTruthy();
	});

	it("shows a dash in the compact pill when the token's expiry is unknown", () => {
		render(<SessionStatusView status="ready" email="a@b.com" fullName="Dev" compact />);

		expect(screen.getByText("—")).toBeTruthy();
	});
});
