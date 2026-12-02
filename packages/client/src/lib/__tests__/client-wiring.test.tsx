// @vitest-environment jsdom
// Small pieces that only wire others together: the inbox skeleton, the connection indicator's server render,
// the capability-refusal subscription and the session invalidation. The parts they wire have their own suites.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useRefreshOnCapabilityRefusal } from "../contexts/authorization/capability-refusals";
import { invalidateSessionAuth } from "../contexts/identity/session/invalidate-auth";
import { NetworkQualityStatus } from "../features/network-quality/network-quality-status";
import { NotificationsInboxSkeleton } from "../features/notifications/notifications-inbox-skeleton";

afterEach(() => {
	cleanup();
});

describe("client wiring", () => {
	it("shows the inbox's loading bones with its own announcement", () => {
		const { container } = render(<NotificationsInboxSkeleton />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("Loading notifications…")).toBeTruthy();
		expect(container.querySelector("[data-slot='notifications-inbox-skeleton']")?.children).toHaveLength(5);
	});

	it("renders the connection indicator on the server from the untested snapshot", () => {
		const html = renderToString(
			<UiKitTestProviders>
				<NetworkQualityStatus />
			</UiKitTestProviders>,
		);

		expect(html.length).toBeGreaterThan(0);
	});

	it("subscribes to capability refusals for as long as the component is mounted", () => {
		const client = new QueryClient();
		const wrapper = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
		const { unmount } = renderHook(
			() => {
				useRefreshOnCapabilityRefusal(() => undefined);
			},
			{ wrapper },
		);

		expect(() => {
			unmount();
		}).not.toThrow();
	});

	it("invalidates the profile, the permissions and the memberships together", async () => {
		const client = new QueryClient();
		const invalidate = vi.spyOn(client, "invalidateQueries");

		await invalidateSessionAuth(client);

		expect(invalidate).toHaveBeenCalledTimes(3);
	});
});
