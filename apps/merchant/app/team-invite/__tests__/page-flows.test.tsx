// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import { getEnrollmentRedirectPath } from "@workspace/client/lib/contexts/identity/edge/restricted-session";
import {
	epochMs,
	TenantTeamInvitePreviewSchema,
	UserResponseSchema,
	type ApiResponseMeta,
	type Envelope,
	type TenantTeamInvitePreview,
	type UserResponse,
} from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import TeamInvitePage from "@/app/team-invite/page";
import { resolveTeamInviteFormError } from "@/contexts/tenancy/lib/team-invite/invite-form";
import { TENANT_ROLE_LABELS } from "@/contexts/tenancy/lib/tenant/role-labels";
import { ROUTES, tenantRoutes } from "@/lib/routes";
import { testEnvelope } from "@/testing/envelope";
import { TestQueryClientProvider } from "@/testing/query-client";

/** Long enough for the API's token schema (16+ characters). */
const TOKEN = "invite-token-0123456789";
const META: ApiResponseMeta = { correlationId: "test", timestamp: epochMs(1_800_000_000_000) };

/** How one mutation settles when the page calls it: through the page's own callbacks. */
type Outcome = { readonly ok: true; readonly data: object } | { readonly ok: false; readonly error: Error } | "pending";

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: object; readonly meta: ApiResponseMeta }) => void;
	readonly onError: (error: Error) => void;
}

interface PageState {
	isAuthenticated: boolean;
	isLoading: boolean;
	user: UserResponse | null;
	readonly outcomes: Map<string, Outcome>;
	readonly inputs: Map<string, object[]>;
}

const state = vi.hoisted((): PageState => ({ isAuthenticated: false, isLoading: false, user: null, outcomes: new Map(), inputs: new Map() }));

const { validateTeamInvite, authLogin, replace, refresh, toastSuccess, toastError, markEnrollmentMessage } = vi.hoisted(() => ({
	validateTeamInvite: vi.fn<(input: { readonly token: string }) => Promise<Envelope<TenantTeamInvitePreview>>>(),
	authLogin: vi.fn<(user: UserResponse, meta: ApiResponseMeta) => void>(),
	replace: vi.fn<(href: string) => void>(),
	refresh: vi.fn<() => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string }) => void>(),
	markEnrollmentMessage: vi.fn<(message: string) => void>(),
}));

/** A mutation hook that records its inputs and settles as the test scripted. */
function scriptedMutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => {
		const outcome = state.outcomes.get(name) ?? "pending";
		return {
			isPending: outcome === "pending" && (state.inputs.get(name)?.length ?? 0) > 0,
			mutate: (input: object): void => {
				state.inputs.set(name, [...(state.inputs.get(name) ?? []), input]);
				const settled = state.outcomes.get(name) ?? "pending";
				if (settled === "pending") {
					return;
				}
				if (settled.ok) {
					options.onSuccess({ data: settled.data, meta: META });
				} else {
					options.onError(settled.error);
				}
			},
		};
	};
}

vi.mock("next/navigation", () => ({
	useSearchParams: (): URLSearchParams => new URLSearchParams({ token: TOKEN }),
}));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ replace, refresh }) }));
vi.mock("@workspace/client/lib/contexts/identity/session/enrollment-message", () => ({ markEnrollmentMessage }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess, error: toastError } };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				validateTeamInvite: { mutate: validateTeamInvite },
				acceptTeamInvite: { useMutation: scriptedMutation("accept") },
				registerAndAcceptTeamInvite: { useMutation: scriptedMutation("register") },
			},
			auth: { verifyLogin: { useMutation: scriptedMutation("verify") } },
		},
		isAuthenticated: state.isAuthenticated,
		isLoading: state.isLoading,
		user: state.user,
		login: authLogin,
	}),
}));

function preview(overrides: Partial<TenantTeamInvitePreview> = {}): TenantTeamInvitePreview {
	return TenantTeamInvitePreviewSchema.parse({
		email: "ada@example.com",
		tenantDisplayName: "Brew and Bean",
		tenantSlug: "brew-and-bean",
		intendedRole: "CASHIER",
		locationScopeType: "ALL_LOCATIONS",
		locationIds: [],
		locationLabels: [],
		expiresAt: epochMs(1_800_000_000_000),
		hasExistingAccount: false,
		...overrides,
	});
}

const ADA: UserResponse = UserResponseSchema.parse({
	id: "0193f2c4-0000-7000-8000-0000000000aa",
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
});

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return (
		<UiKitTestProviders>
			<TestQueryClientProvider>{children}</TestQueryClientProvider>
		</UiKitTestProviders>
	);
}

async function renderInvite(shown: TenantTeamInvitePreview = preview()): Promise<void> {
	validateTeamInvite.mockResolvedValue(testEnvelope(shown, META));
	render(<TeamInvitePage />, { wrapper: Providers });
	await screen.findByRole("heading", { name: `Join ${shown.tenantDisplayName}`.trim() });
}

function settle(name: string, outcome: Outcome): void {
	state.outcomes.set(name, outcome);
}

async function submitAccount(fullName: string, password: string): Promise<void> {
	fireEvent.change(screen.getByLabelText("Full name"), { target: { value: fullName } });
	fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
	await act(async (): Promise<void> => {
		// Submitted as the browser would after its own checks (jsdom would stop at `required` before the page's own validation).
		const form = screen.getByRole("button", { name: "Create account & join team" }).closest("form");
		if (form !== null) {
			fireEvent.submit(form);
		}
		await Promise.resolve();
	});
}

const STRONG_PASSWORD = "Correct-Horse-9-Battery";
const PENDING_VERIFICATION = { requiresVerification: true, verificationId: "verification-1", message: "We sent a code to ada@example.com." };

beforeEach((): void => {
	state.isAuthenticated = false;
	state.isLoading = false;
	state.user = null;
	state.outcomes.clear();
	state.inputs.clear();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("TeamInvitePage: reading the invitation", () => {
	it("explains an invitation the API cannot find", async () => {
		const notFound = new ApiError({ message: "Not found", error: "NOT_FOUND", statusCode: 404 });
		validateTeamInvite.mockRejectedValue(notFound);
		render(<TeamInvitePage />, { wrapper: Providers });

		expect(await screen.findByText(resolveTeamInviteFormError(notFound))).toBeTruthy();
		expect(validateTeamInvite).toHaveBeenCalledWith({ token: TOKEN });
	});

	it("shows the shop, the role, the invited email and every location", async () => {
		await renderInvite();

		expect(screen.getByText("BA")).toBeTruthy();
		expect(screen.getByText(TENANT_ROLE_LABELS.CASHIER)).toBeTruthy();
		expect(screen.getAllByText("ada@example.com").length).toBeGreaterThan(0);
		expect(screen.getByText("All locations")).toBeTruthy();
	});

	it("names the locations an invitation is limited to", async () => {
		await renderInvite(
			preview({
				tenantDisplayName: "Acme",
				locationScopeType: "SELECTED",
				locationLabels: [
					{ id: "0193f2c4-0000-7000-8000-0000000000b1", name: "KLCC" },
					{ id: "0193f2c4-0000-7000-8000-0000000000b2", name: "Bangsar" },
				],
			}),
		);

		expect(screen.getByText("AC")).toBeTruthy();
		expect(screen.getByText("KLCC, Bangsar")).toBeTruthy();
	});

	it("says 'selected locations' when the names are not available", async () => {
		await renderInvite(preview({ locationScopeType: "SELECTED", locationLabels: [] }));

		expect(screen.getByText("Selected locations")).toBeTruthy();
	});

	it("draws a question mark for a shop whose name is blank", async () => {
		await renderInvite(preview({ tenantDisplayName: "   " }));

		expect(screen.getByText("?")).toBeTruthy();
	});
});

describe("TeamInvitePage: a new member creates an account", () => {
	it("checks the details before asking the API", async () => {
		await renderInvite();

		await submitAccount("", STRONG_PASSWORD);

		expect(screen.getByText(/./u, { selector: "form p.text-destructive" })).toBeTruthy();
		expect(state.inputs.get("register")).toBeUndefined();
	});

	it("registers, verifies the emailed code, then signs in and opens the shop's dashboard", async () => {
		await renderInvite();
		settle("register", { ok: true, data: PENDING_VERIFICATION });

		await submitAccount("Ada Lovelace", STRONG_PASSWORD);

		expect(state.inputs.get("register")).toEqual([{ token: TOKEN, fullName: "Ada Lovelace", password: STRONG_PASSWORD }]);
		expect(screen.getByText("We sent a code to ada@example.com.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Create account & join team" })).toBeNull();

		// Only digits are kept, up to the code's length; an incomplete code is never sent.
		const codeInput = screen.getByLabelText("Verification code");
		fireEvent.change(codeInput, { target: { value: "12a3" } });
		expect(codeInput).toHaveProperty("value", "123");
		fireEvent.submit(codeInput.closest("form") ?? codeInput);
		expect(state.inputs.get("verify")).toBeUndefined();

		settle("verify", { ok: true, data: { user: ADA } });
		fireEvent.change(codeInput, { target: { value: "123 456" } });
		fireEvent.click(screen.getByRole("button", { name: "Verify and continue" }));

		expect(state.inputs.get("verify")).toEqual([{ verificationId: "verification-1", code: "123456" }]);
		expect(authLogin).toHaveBeenCalledWith(ADA, META);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Welcome to the team" });
		expect(replace).toHaveBeenCalledWith(tenantRoutes("brew-and-bean").dashboard);
		expect(refresh).toHaveBeenCalled();
	});

	it("shows the account being created, then the code being checked, while each request is in flight", async () => {
		// A request already sent and not yet answered.
		state.inputs.set("register", [{ token: TOKEN }]);
		await renderInvite();
		expect(screen.getByRole("button", { name: "Creating account…" }).hasAttribute("disabled")).toBe(true);
		cleanup();
		state.inputs.clear();

		state.inputs.set("verify", [{ verificationId: "verification-1" }]);
		await renderInvite();
		settle("register", { ok: true, data: PENDING_VERIFICATION });
		await submitAccount("Ada Lovelace", STRONG_PASSWORD);

		expect(screen.getByRole("button", { name: "Verifying…" }).hasAttribute("disabled")).toBe(true);
	});

	it("shows why a code was refused", async () => {
		await renderInvite();
		settle("register", { ok: true, data: PENDING_VERIFICATION });
		await submitAccount("Ada Lovelace", STRONG_PASSWORD);
		const refused = new ApiError({ message: "Invalid code", error: "INVALID_CODE", statusCode: 400 });
		settle("verify", { ok: false, error: refused });

		fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "000000" } });
		fireEvent.click(screen.getByRole("button", { name: "Verify and continue" }));

		expect(screen.getByText(resolveAuthErrorMessage(refused))).toBeTruthy();
		expect(replace).not.toHaveBeenCalled();
	});

	it("sends a member who must finish enrolling to the enrollment step, with the message to show there", async () => {
		await renderInvite();
		settle("register", { ok: true, data: { requiresEnrollment: true, enrollmentReason: "mfa_enrollment", message: "Set up two-factor first.", user: ADA } });

		await submitAccount("Ada Lovelace", STRONG_PASSWORD);

		expect(authLogin).toHaveBeenCalledWith(ADA, META);
		expect(markEnrollmentMessage).toHaveBeenCalledWith("Set up two-factor first.");
		expect(replace).toHaveBeenCalledWith(getEnrollmentRedirectPath("merchant", "mfa_enrollment", "brew-and-bean"));
	});

	it("prefers the shop the API names for the enrollment step, and signs no one in without a profile", async () => {
		await renderInvite();
		settle("register", { ok: true, data: { requiresEnrollment: true, enrollmentReason: "email_verification", message: "Verify your email.", tenantSlug: "other-shop" } });

		await submitAccount("Ada Lovelace", STRONG_PASSWORD);

		expect(authLogin).not.toHaveBeenCalled();
		expect(replace).toHaveBeenCalledWith(getEnrollmentRedirectPath("merchant", "email_verification", "other-shop"));
	});

	it("asks for a manual sign-in when the answer is none it knows", async () => {
		await renderInvite();
		settle("register", { ok: true, data: { requiresTwoFactor: true, challengeId: "challenge-1", message: "Two-factor" } });

		await submitAccount("Ada Lovelace", STRONG_PASSWORD);

		expect(screen.getByText("Unexpected sign-in response. Try signing in manually.")).toBeTruthy();
		expect(replace).not.toHaveBeenCalled();
	});

	it("shows why the account could not be created", async () => {
		await renderInvite();
		const taken = new ApiError({ message: "Email taken", error: "EMAIL_TAKEN", statusCode: 409 });
		settle("register", { ok: false, error: taken });

		await submitAccount("Ada Lovelace", STRONG_PASSWORD);

		expect(screen.getByText(resolveTeamInviteFormError(taken))).toBeTruthy();
	});

	it("signs straight in when the account needs no verification", async () => {
		await renderInvite();
		settle("register", { ok: true, data: { user: ADA } });

		await submitAccount("Ada Lovelace", STRONG_PASSWORD);

		expect(authLogin).toHaveBeenCalledWith(ADA, META);
		expect(replace).toHaveBeenCalledWith(tenantRoutes("brew-and-bean").dashboard);
	});
});

describe("TeamInvitePage: an existing member", () => {
	it("asks a signed-out member to sign in with the invited email, and come back here", async () => {
		await renderInvite(preview({ hasExistingAccount: true }));

		const link = screen.getByRole("link", { name: "Sign in to accept" });
		const href = new URL(link.getAttribute("href") ?? "", "http://merchant.test");
		expect(href.pathname).toBe(ROUTES.auth.login);
		expect(href.searchParams.get("email")).toBe("ada@example.com");
		expect(href.searchParams.get("redirect")).toBe(`${ROUTES.teamInvite}?token=${TOKEN}`);
		expect(screen.queryByLabelText("Full name")).toBeNull();
	});

	it("lets the invited member accept, whatever the email's case, and opens the shop", async () => {
		state.isAuthenticated = true;
		state.user = { ...ADA, email: "ADA@Example.com" };
		settle("accept", { ok: true, data: { tenantSlug: "brew-and-bean" } });
		await renderInvite(preview({ hasExistingAccount: true }));

		fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));

		expect(state.inputs.get("accept")).toEqual([{ token: TOKEN }]);
		expect(replace).toHaveBeenCalledWith(tenantRoutes("brew-and-bean").dashboard);
	});

	it("shows the member joining while the acceptance is in flight", async () => {
		state.isAuthenticated = true;
		state.user = ADA;
		// The acceptance was sent and has not been answered yet.
		state.inputs.set("accept", [{ token: TOKEN }]);
		await renderInvite(preview({ hasExistingAccount: true }));

		expect(screen.getByRole("button", { name: "Joining team…" }).hasAttribute("disabled")).toBe(true);
	});

	it("says why accepting failed", async () => {
		state.isAuthenticated = true;
		state.user = ADA;
		const gone = new ApiError({ message: "Invite used", error: "INVITE_USED", statusCode: 409 });
		settle("accept", { ok: false, error: gone });
		await renderInvite(preview({ hasExistingAccount: true }));

		fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));

		expect(toastError).toHaveBeenCalledWith({ title: resolveAuthErrorMessage(gone) });
	});

	it("tells a member signed in as someone else to switch accounts", async () => {
		state.isAuthenticated = true;
		state.user = { ...ADA, email: "grace@example.com" };
		await renderInvite(preview({ hasExistingAccount: true }));

		expect(screen.getByText(/You're signed in as/u).textContent).toContain("grace@example.com");
		expect(screen.getByRole("link", { name: "Sign in with invited email" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Accept invitation" })).toBeNull();
	});

	it("offers no action while the session is still being checked", async () => {
		state.isLoading = true;
		await renderInvite(preview({ hasExistingAccount: true }));

		expect(screen.queryByRole("link", { name: "Sign in to accept" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Accept invitation" })).toBeNull();
	});
});
