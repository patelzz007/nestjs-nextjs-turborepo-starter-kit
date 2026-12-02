// @vitest-environment jsdom
// The app's chrome components that only compose others: each child is a probe, so the suite checks what each
// shell hands its parts (the parts have their own suites).
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ServerUser } from "@/contexts/identity/lib/server";

interface Probes {
	authUser: { readonly id: string; readonly fullName: string } | null;
	paletteOwner: string | null | undefined;
	sidebarUserName: string | null | undefined;
	redirectOnUnauthorized: (() => boolean) | undefined;
	revalidate: boolean | undefined;
	pathname: string;
	token: string | null | undefined;
}

const probes = vi.hoisted((): Probes => ({
	authUser: null,
	paletteOwner: undefined,
	sidebarUserName: undefined,
	redirectOnUnauthorized: undefined,
	revalidate: undefined,
	pathname: "/",
	token: undefined,
}));

function Passthrough({ children }: { readonly children?: React.ReactNode }): React.JSX.Element {
	return <>{children}</>;
}

vi.mock("next/navigation", () => ({
	usePathname: (): string => probes.pathname,
	useSearchParams: (): URLSearchParams => new URLSearchParams("token=signed-token"),
}));
vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuthUser: (): Probes["authUser"] => probes.authUser }));
vi.mock("@workspace/client/lib/features/sidebar/facade", () => ({ SidebarStoreProvider: Passthrough }));
vi.mock("@workspace/client/lib/features/command-palette/facade", () => ({
	CommandPaletteStoreProvider: ({ ownerId, children }: { readonly ownerId: string | null; readonly children: React.ReactNode }): React.JSX.Element => {
		probes.paletteOwner = ownerId;
		return <>{children}</>;
	},
}));
vi.mock("@workspace/client/lib/features/sidebar/store-bound-panel-shell", () => ({
	StoreBoundAppPanelShell: ({ sidebar, children }: { readonly sidebar: React.ReactNode; readonly children: React.ReactNode }): React.JSX.Element => (
		<div>
			{sidebar}
			{children}
		</div>
	),
}));
vi.mock("@/components/layout/web-sidebar-panel", () => ({
	WebSidebarPanel: ({ userName }: { readonly userName: string | null }): null => {
		probes.sidebarUserName = userName;
		return null;
	},
}));
vi.mock("@/components/layout/web-topbar", () => ({ WebTopbar: (): null => null }));
vi.mock("@/components/impersonation/impersonation-banner", () => ({ ImpersonationBanner: (): null => null }));
vi.mock("@workspace/client/lib/contexts/identity/session/session-check-notice", () => ({ SessionCheckNotice: (): null => null }));
vi.mock("@/contexts/identity/components/route-access-guard", () => ({ WebRouteAccessGuard: Passthrough }));
vi.mock("@workspace/client/lib/contexts/identity/session/client-auth-wrapper", () => ({
	ClientAuthWrapper: ({
		shouldRedirectOnUnauthorized,
		revalidateSessionEnabled,
		children,
	}: {
		readonly shouldRedirectOnUnauthorized: () => boolean;
		readonly revalidateSessionEnabled: boolean;
		readonly children: React.ReactNode;
	}): React.JSX.Element => {
		probes.redirectOnUnauthorized = shouldRedirectOnUnauthorized;
		probes.revalidate = revalidateSessionEnabled;
		return <>{children}</>;
	},
}));
vi.mock("@/contexts/identity/components/profile-picture-section", () => ({ ProfilePictureSection: (): React.JSX.Element => <p>profile picture</p> }));
vi.mock("@workspace/client/lib/contexts/identity/mfa/security-settings-panel", () => ({ SecuritySettingsPanel: Passthrough }));
vi.mock("@workspace/client/lib/contexts/privacy", () => ({ PrivacySettingsSections: (): React.JSX.Element => <p>privacy</p> }));
vi.mock("@/components/landing/landing-header", () => ({ LandingHeader: (): React.JSX.Element => <p>header</p> }));
vi.mock("@/components/landing/landing-footer", () => ({ LandingFooter: (): React.JSX.Element => <p>footer</p> }));
vi.mock("@workspace/ui/components/auth-layout", () => ({ AuthLayout: Passthrough }));
vi.mock("@/contexts/notifications/components/unsubscribe-view", () => ({
	UnsubscribeView: ({ token }: { readonly token: string | null }): null => {
		probes.token = token;
		return null;
	},
}));

const { DashboardShell } = await import("@/components/dashboard/shared/shell");
const { DashboardSettingsView } = await import("@/components/dashboard/shared/settings-view");
const { LandingShell } = await import("@/components/landing/landing-shell");
const { WebClientAuthWrapper } = await import("@/contexts/identity/components/web-client-auth-wrapper");
const { default: WebUnsubscribePage } = await import("@/app/unsubscribe/page");

afterEach(() => {
	cleanup();
	probes.authUser = null;
	probes.pathname = "/";
});

describe("DashboardShell", () => {
	const initialUser: ServerUser = { name: "Ada Lovelace", email: "ada@example.com" };

	it("names the signed-in member in the sidebar and keys the palette to them", () => {
		probes.authUser = { id: "u_1", fullName: "Ada L." };
		render(<DashboardShell initialUser={initialUser}>page</DashboardShell>);
		expect(screen.getByText("page")).toBeTruthy();
		expect(probes.sidebarUserName).toBe("Ada L.");
		expect(probes.paletteOwner).toBe("u_1");
	});

	it("falls back to the server's first-paint user, then to no name", () => {
		render(<DashboardShell initialUser={initialUser}>page</DashboardShell>);
		expect(probes.sidebarUserName).toBe("Ada Lovelace");
		expect(probes.paletteOwner).toBeNull();
		cleanup();
		render(<DashboardShell>page</DashboardShell>);
		expect(probes.sidebarUserName).toBeNull();
	});
});

describe("the other shells", () => {
	it("lays out the settings page, the landing chrome and the unsubscribe page", () => {
		render(<DashboardSettingsView />);
		expect(screen.getByText("profile picture")).toBeTruthy();
		cleanup();
		render(<LandingShell>landing</LandingShell>);
		expect(screen.getByText("header")).toBeTruthy();
		expect(screen.getByText("landing")).toBeTruthy();
		cleanup();
		render(<WebUnsubscribePage />);
		expect(probes.token).toBe("signed-token");
	});
});

describe("WebClientAuthWrapper", () => {
	it("redirects on 401 only off guest-browsable pages, and skips revalidation on sign-in pages", () => {
		probes.pathname = "/dashboard/wallet";
		render(<WebClientAuthWrapper sessionActive>child</WebClientAuthWrapper>);
		expect(probes.redirectOnUnauthorized?.()).toBe(true);
		expect(probes.revalidate).toBe(true);
		cleanup();
		probes.pathname = "/auth/login";
		render(<WebClientAuthWrapper sessionActive={false}>child</WebClientAuthWrapper>);
		expect(probes.revalidate).toBe(false);
	});
});
