// @vitest-environment jsdom
// The merchant app's pieces that only compose others: each child is a probe, so the suite checks what each shell
// hands its parts (the parts have their own suites).
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

interface Probes {
	redirectedTo: string | undefined;
	flags: { readonly tenantId: string | null; readonly locationId: string | null } | undefined;
	impersonating: boolean | undefined;
	settingsSlug: string | undefined;
	isImpersonating: boolean;
	readonly logout: () => Promise<void>;
	readonly clearedCookies: string[];
	readonly retry: () => void;
}

const probes = vi.hoisted((): Probes => ({
	redirectedTo: undefined,
	flags: undefined,
	impersonating: undefined,
	settingsSlug: undefined,
	isImpersonating: true,
	logout: vi.fn<() => Promise<void>>(() => Promise.resolve()),
	clearedCookies: [],
	retry: vi.fn<() => void>(),
}));

function Passthrough({ children }: { readonly children?: React.ReactNode }): React.JSX.Element {
	return <>{children}</>;
}

vi.mock("next/navigation", () => ({
	redirect: (url: string): void => {
		probes.redirectedTo = url;
	},
}));
vi.mock("@workspace/ui/components/auth-layout", () => ({ AuthLayout: Passthrough }));
vi.mock("@workspace/client/lib/contexts/identity/forms/forgot-password-form", () => ({
	ForgotPasswordForm: ({ loginHref }: { readonly loginHref: string }): React.JSX.Element => <a href={loginHref}>forgot form</a>,
}));
vi.mock("@/features/tenant-context/facade", () => ({
	useActiveTenantId: (): string => "tenant-1",
	useActiveLocationFilter: (): { readonly locationId: string | null } => ({ locationId: null }),
}));
vi.mock("@workspace/client/lib/contexts/feature-flags", () => ({
	FeatureFlagsProvider: ({
		tenantId,
		locationId,
		children,
	}: {
		readonly tenantId: string | null;
		readonly locationId: string | null;
		readonly children: React.ReactNode;
	}): React.JSX.Element => {
		probes.flags = { tenantId, locationId };
		return <>{children}</>;
	},
}));
vi.mock("@/components/impersonation/impersonation-banner", () => ({
	ImpersonationBanner: ({ initialIsImpersonating }: { readonly initialIsImpersonating: boolean }): null => {
		probes.impersonating = initialIsImpersonating;
		return null;
	},
}));
vi.mock("@/contexts/identity/components/email-verification-banner", () => ({ EmailVerificationBanner: (): React.JSX.Element => <p>verify email</p> }));
vi.mock("@workspace/client/lib/contexts/identity/session/session-check-notice", () => ({ SessionCheckNotice: (): React.JSX.Element => <p>session notice</p> }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		logout: probes.logout,
		api: { auth: { permissions: { useQuery: (): object => ({ data: { data: { isImpersonating: probes.isImpersonating } } }) } } },
	}),
}));
vi.mock("@workspace/client/lib/contexts/identity/impersonation/impersonate-user-panel", () => ({
	ImpersonateUserPanel: ({ isImpersonating, labels }: { readonly isImpersonating: boolean; readonly labels: { readonly title: string } }): React.JSX.Element => (
		<p>
			{labels.title}: {String(isImpersonating)}
		</p>
	),
}));
vi.mock("@/contexts/tenancy/lib/tenant/slug", () => ({
	clearTenantSlugCookie: (): void => {
		probes.clearedCookies.push("slug");
	},
}));
vi.mock("@/contexts/tenancy/lib/tenant/location", () => ({
	clearAllLocationCookies: (): void => {
		probes.clearedCookies.push("locations");
	},
}));
vi.mock("@/contexts/tenancy/components/settings/merchant-settings-shell", () => ({
	MerchantSettingsShell: ({ tenantSlug, children }: { readonly tenantSlug: string; readonly children: React.ReactNode }): React.JSX.Element => {
		probes.settingsSlug = tenantSlug;
		return <>{children}</>;
	},
}));
vi.mock("@/components/merchant-ui/route-error-state", () => ({
	MerchantRouteErrorState: ({ digest, onRetry }: { readonly digest?: string; readonly onRetry: () => void }): React.JSX.Element => (
		<button type="button" onClick={onRetry}>
			retry {digest}
		</button>
	),
}));

const { default: MerchantForgotPasswordPage } = await import("@/app/auth/forgot-password/page");
const { default: LegacyMerchantVerifyEmailPage } = await import("@/app/auth/verify-email/[token]/page");
const { MerchantFeatureFlags } = await import("@/components/merchant-feature-flags");
const { MerchantShellBanners } = await import("@/components/merchant-shell-banners");
const { ImpersonateUserPanel } = await import("@/components/impersonation/impersonate-user-panel");
const { useMerchantLogout } = await import("@/lib/session/use-merchant-logout");
const { default: TenantSettingsLayout } = await import("@/app/t/[tenantSlug]/(settings)/layout");
const { default: MerchantRootError } = await import("@/app/error");
const { ROUTES } = await import("@/lib/routes");

afterEach(() => {
	cleanup();
	probes.clearedCookies.length = 0;
});

describe("merchant shells", () => {
	it("lays the forgot-password form in the auth layout, back to the merchant sign-in", () => {
		render(<MerchantForgotPasswordPage />);
		expect(screen.getByText("forgot form").getAttribute("href")).toBe(ROUTES.auth.login);
	});

	it("sends a legacy verification link to the verify page with its token in the query", async () => {
		await LegacyMerchantVerifyEmailPage({ params: Promise.resolve({ token: "tok-1" }) });
		expect(probes.redirectedTo).toBe(`${ROUTES.auth.verifyEmail}?token=tok-1`);
	});

	it("asks the flags for the active store, and stacks the shell banners", () => {
		render(
			<MerchantFeatureFlags initialBundle={null}>
				<MerchantShellBanners />
			</MerchantFeatureFlags>,
		);
		expect(probes.flags).toEqual({ tenantId: "tenant-1", locationId: null });
		expect(probes.impersonating).toBe(false);
		expect(screen.getByText("verify email")).toBeTruthy();
		expect(screen.getByText("session notice")).toBeTruthy();
	});

	it("names the merchant impersonation panel and says whether this session impersonates", () => {
		render(<ImpersonateUserPanel />);
		expect(screen.getByText("Impersonate merchant user: true")).toBeTruthy();
	});

	it("forgets the store and location choices before signing out", async () => {
		const { result } = renderHook(useMerchantLogout);
		await result.current();
		expect(probes.clearedCookies).toEqual(["slug", "locations"]);
		expect(probes.logout).toHaveBeenCalledTimes(1);
	});

	it("puts every settings page in the settings shell of its store", async () => {
		render(await TenantSettingsLayout({ params: Promise.resolve({ tenantSlug: "acme" }), children: <p>section</p> }));
		expect(probes.settingsSlug).toBe("acme");
		expect(screen.getByText("section")).toBeTruthy();
	});

	it("shows the root error with its digest and retries on demand", () => {
		const error = Object.assign(new Error("boom"), { digest: "d-1" });
		render(<MerchantRootError error={error} retry={probes.retry} />);
		screen.getByRole("button", { name: "retry d-1" }).click();
		expect(probes.retry).toHaveBeenCalledTimes(1);
	});
});
