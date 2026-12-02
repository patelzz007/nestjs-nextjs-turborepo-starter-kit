// @vitest-environment jsdom
// The topbar's profile card: the signed-in user's name and email, only the personal and settings pages the session
// may open (each opens its page), and Logout.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthorizedNavigationProvider } from "@/components/layout/authorized-navigation";
import { ROUTES } from "@/lib/routes";

import { Profile01 } from "../profile-01";

const { routerPush } = vi.hoisted(() => ({ routerPush: vi.fn<(href: string) => void>() }));

vi.mock("next/navigation", () => ({
	useRouter: (): object => ({ push: routerPush }),
}));

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

function renderCard(canAccessRoute: (href: string) => boolean, onLogout: () => void = vi.fn()): void {
	render(
		<AuthorizedNavigationProvider searchableItems={[]} canAccessRoute={canAccessRoute}>
			<Profile01 user={{ name: "Ada Lovelace", email: "ada@example.com", avatar: null }} onLogout={onLogout} />
		</AuthorizedNavigationProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

describe("Profile01", () => {
	it("shows the user and opens each page the session may open", () => {
		renderCard((): boolean => true);

		expect(screen.getByText("Ada Lovelace")).toBeTruthy();
		expect(screen.getByText("ada@example.com")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Security" }));
		expect(routerPush).toHaveBeenCalledWith(expect.stringContaining(ROUTES.account.security));
	});

	it("offers only the pages the route guard allows", () => {
		renderCard((href: string): boolean => href !== ROUTES.settings.index);

		expect(screen.getByRole("button", { name: "Profile" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
	});

	it("logs out", () => {
		const onLogout = vi.fn<() => void>();
		renderCard((): boolean => false, onLogout);

		fireEvent.click(screen.getByRole("button", { name: "Logout" }));
		expect(onLogout).toHaveBeenCalledTimes(1);
	});
});
