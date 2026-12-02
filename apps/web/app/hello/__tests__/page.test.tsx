// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type * as ServerApi from "@workspace/client/lib/api/server-api";
import { epochMs, LIST_SLOT_INDEX, UserResponseSchema, type Envelope, type UserResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TEST_RESPONSE_META, testEnvelope } from "@/testing/envelope";
import { loginPath, ROUTES } from "@/lib/routes";
import { pageExit } from "@/testing/navigation";
import { failedQuery, httpFailure } from "@/testing/server-query";

import HelloLoading from "../loading";
import HelloPage from "../page";

const { meQuery, guardWebPage, helloView } = vi.hoisted(() => ({
	meQuery: vi.fn<(input: undefined) => Promise<Envelope<UserResponse>>>(),
	guardWebPage: vi.fn<(returnPath: string) => Promise<void>>(),
	helloView: vi.fn<(props: { readonly initialEnvelope: Envelope<UserResponse> }) => React.JSX.Element>(),
}));

vi.mock("@/lib/web-server-api", () => ({ createWebServerCaller: (): object => ({ auth: { me: { query: meQuery } } }) }));
vi.mock("@/contexts/identity/lib/page-guard", () => ({ guardWebPage }));
// The client view is a probe: this suite checks what the server hands it (hello-view*.test.tsx test the view).
vi.mock("../hello-view", () => ({ default: helloView }));
vi.mock("@workspace/client/lib/api/server-api", async (importOriginal) => {
	const { withTestFailureClassifier } = await import("@/testing/server-query");
	return withTestFailureClassifier(await importOriginal<typeof ServerApi>());
});
vi.mock("next/navigation", async (importOriginal) => {
	const { withNavigationSignals } = await import("@/testing/navigation");
	return withNavigationSignals(await importOriginal<typeof import("next/navigation")>());
});

const PROFILE: Envelope<UserResponse> = testEnvelope(
	UserResponseSchema.parse({
		id: "member-x",
		email: "ada@example.com",
		fullName: "Ada Lovelace",
		isActive: true,
		isSuperAdmin: false,
		isEmailVerified: true,
		twoFactorEnabled: false,
		hasAdminAccess: false,
		tokenVersion: 1,
		roles: [],
		createdAt: epochMs(0),
		updatedAt: epochMs(0),
		isDeleted: false,
		deletedAt: null,
	}),
	TEST_RESPONSE_META,
);

async function renderPage(): Promise<void> {
	render(await HelloPage());
}

beforeEach((): void => {
	guardWebPage.mockResolvedValue(undefined);
	helloView.mockReturnValue(<p>hello view</p>);
	vi.spyOn(console, "error").mockImplementation((): void => {
		// unexpected failures are logged; asserted where relevant
	});
});

afterEach((): void => {
	cleanup();
	vi.resetAllMocks();
	vi.restoreAllMocks();
});

describe("HelloPage (server)", () => {
	it("guards the page, then hands the server's profile to the view for its first paint", async () => {
		meQuery.mockResolvedValue(PROFILE);

		await renderPage();

		expect(guardWebPage).toHaveBeenCalledWith(ROUTES.hello);
		expect(helloView.mock.lastCall?.[LIST_SLOT_INDEX.first]).toEqual({ initialEnvelope: PROFILE });
		expect(screen.getByText("hello view")).toBeTruthy();
	});

	it("sends a visitor without a usable session to sign-in, and back here afterwards", async () => {
		meQuery.mockImplementation(() => failedQuery(httpFailure(401)));

		await expect(pageExit(renderPage)).resolves.toEqual({ kind: "redirect", url: loginPath(ROUTES.hello) });
		expect(helloView).not.toHaveBeenCalled();
	});

	it("lets any other failure reach the error page instead of rendering a profile it does not have", async () => {
		meQuery.mockImplementation(() => failedQuery(httpFailure(500)));

		await expect(renderPage()).rejects.toThrow("auth.me failed during server render");
		expect(helloView).not.toHaveBeenCalled();
	});
});

describe("HelloLoading", () => {
	it("shows the profile skeleton while the server fetches", () => {
		render(<HelloLoading />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("status")).toBeTruthy();
	});
});
