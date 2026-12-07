// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
	epochMs,
	type Envelope,
	type LinkedSocialIdentity,
	type LinkedSocialIdentityList,
	type SocialIdentityMessageResponse,
	type SocialIdentityPathInput,
	type SocialProvider,
	type SocialStartInput,
	type SocialStartResponse,
} from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import type { JSX, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { envelopeFixture } from "../../../../../testing/auth-fixtures";
import { ClientTestProviders } from "../../../../../testing/client-test-providers";
import { LINKED_ACCOUNTS_LABELS } from "../linked-accounts-labels";
import { LinkedAccountsSection } from "../linked-accounts-section";

const BINDING = "ab".repeat(32);
const STATE = "cd".repeat(32);
const AUTHORIZATION_URL = `https://github.test/login/oauth/authorize?state=${STATE}`;

const mocks = vi.hoisted(() => ({
	providers: vi.fn<() => readonly SocialProvider[]>(),
	list: vi.fn<() => Envelope<LinkedSocialIdentityList> | undefined>(),
	listError: vi.fn<() => Error | null>(),
	linkStart: vi.fn<(input: SocialStartInput) => Promise<Envelope<SocialStartResponse>>>(),
	unlink: vi.fn<(input: SocialIdentityPathInput) => Promise<Envelope<SocialIdentityMessageResponse>>>(),
	unlinkError: vi.fn<() => Error | null>(),
	leaveForProvider: vi.fn<(url: string) => void>(),
}));

vi.mock("../../forms/leave-for-provider", () => ({ leaveForProvider: mocks.leaveForProvider }));

vi.mock("../../index", () => {
	const mutation = <TMutate,>(
		mutateAsync: TMutate,
		error: () => Error | null = (): null => null,
	): { readonly useMutation: () => { readonly mutateAsync: TMutate; readonly isPending: boolean; readonly error: Error | null; readonly reset: () => void } } => ({
		useMutation: () => ({ mutateAsync, isPending: false, error: error(), reset: (): void => undefined }),
	});
	const api = {
		auth: {
			socialProviders: {
				useQuery: (): { readonly data: Envelope<{ readonly providers: readonly SocialProvider[] }> } => ({ data: envelopeFixture({ providers: mocks.providers() }) }),
			},
			socialIdentities: {
				useQuery: (): {
					readonly data: Envelope<LinkedSocialIdentityList> | undefined;
					readonly isPending: boolean;
					readonly isError: boolean;
					readonly error: Error | null;
				} => {
					const data = mocks.list();
					const error = mocks.listError();
					return { data, isPending: data === undefined && error === null, isError: error !== null, error };
				},
			},
			socialLinkStart: mutation(mocks.linkStart),
			unlinkSocialIdentity: mutation(mocks.unlink, mocks.unlinkError),
		},
	};
	return { useAuth: (): { readonly api: typeof api } => ({ api }) };
});

const GOOGLE: LinkedSocialIdentity = {
	id: "019b76da-a810-7000-8000-0000000000c1",
	provider: "GOOGLE",
	email: "member@gmail.com",
	displayName: "Member",
	linkedAt: epochMs(1_786_000_000_000),
	lastSignInAt: null,
};
const GITHUB: LinkedSocialIdentity = {
	...GOOGLE,
	id: "019b76da-a810-7000-8000-0000000000c2",
	provider: "GITHUB",
	email: null,
	displayName: null,
	lastSignInAt: epochMs(Date.now() - 60_000),
};

let queryClient = new QueryClient();

function Providers({ children }: { readonly children: ReactNode }): JSX.Element {
	return (
		<QueryClientProvider client={queryClient}>
			<ClientTestProviders>{children}</ClientTestProviders>
		</QueryClientProvider>
	);
}

beforeEach(() => {
	vi.clearAllMocks();
	queryClient = new QueryClient();
	mocks.providers.mockReturnValue(["GOOGLE", "GITHUB"]);
	mocks.list.mockReturnValue(envelopeFixture({ identities: [GOOGLE, GITHUB] }));
	mocks.listError.mockReturnValue(null);
	mocks.unlinkError.mockReturnValue(null);
});

afterEach(() => {
	cleanup();
	window.sessionStorage.clear();
});

describe("LinkedAccountsSection", () => {
	it("lists each linked account with what the provider reported", () => {
		render(<LinkedAccountsSection />, { wrapper: Providers });

		const list = screen.getByRole("list", { name: LINKED_ACCOUNTS_LABELS.listLabel });
		expect(within(list).getByText("Google")).toBeDefined();
		expect(within(list).getByText("member@gmail.com")).toBeDefined();
		expect(within(list).getByText("GitHub")).toBeDefined();
		expect(within(list).getAllByText(LINKED_ACCOUNTS_LABELS.neverSignedIn)).toHaveLength(1);
	});

	it("shows the reported name when there is no email, and says when nothing is linked", () => {
		mocks.list.mockReturnValue(envelopeFixture({ identities: [{ ...GITHUB, displayName: "octocat" }] }));
		const { unmount } = render(<LinkedAccountsSection />, { wrapper: Providers });
		expect(screen.getByText("octocat")).toBeDefined();
		unmount();

		mocks.list.mockReturnValue(envelopeFixture({ identities: [] }));
		render(<LinkedAccountsSection />, { wrapper: Providers });
		expect(screen.getByText(LINKED_ACCOUNTS_LABELS.empty)).toBeDefined();
	});

	it("holds the list's place while it loads, and says why it could not load", () => {
		mocks.list.mockReturnValue(undefined);
		const { unmount } = render(<LinkedAccountsSection />, { wrapper: Providers });
		expect(screen.getByRole("status")).toBeDefined();
		unmount();

		mocks.listError.mockReturnValue(new Error("Service unavailable"));
		render(<LinkedAccountsSection />, { wrapper: Providers });
		expect(screen.getByRole("alert").textContent).toBe("Service unavailable");
	});

	it("shows nothing when no provider is configured and nothing is linked, and only the list when none is configured", () => {
		mocks.providers.mockReturnValue([]);
		mocks.list.mockReturnValue(envelopeFixture({ identities: [] }));
		const { container, unmount } = render(<LinkedAccountsSection />, { wrapper: Providers });
		expect(container.childElementCount).toBe(0);
		unmount();

		mocks.list.mockReturnValue(envelopeFixture({ identities: [GOOGLE] }));
		render(<LinkedAccountsSection />, { wrapper: Providers });
		expect(screen.getByText("member@gmail.com")).toBeDefined();
		expect(screen.queryByText(LINKED_ACCOUNTS_LABELS.linkTitle)).toBeNull();
	});

	it("links another account: keeps the binding for this tab and leaves for the provider", async () => {
		mocks.linkStart.mockResolvedValue(envelopeFixture({ authorizationUrl: AUTHORIZATION_URL, binding: BINDING }));
		render(<LinkedAccountsSection />, { wrapper: Providers });

		fireEvent.click(screen.getByRole("button", { name: "Continue with GitHub" }));

		await waitFor((): void => {
			expect(mocks.leaveForProvider).toHaveBeenCalledWith(AUTHORIZATION_URL);
		});
		expect(mocks.linkStart).toHaveBeenCalledWith({ provider: "GITHUB" });
		expect(JSON.parse(window.sessionStorage.getItem(`social-sign-in:${STATE}`) ?? "null")).toEqual({ binding: BINDING, purpose: "LINK" });
		expect(screen.getByRole("button", { name: "Opening GitHub..." })).toHaveProperty("disabled", true);
	});

	it("shows a refused link and lets the person choose again", async () => {
		mocks.linkStart.mockRejectedValue(new Error("Sign-in with this provider is not available"));
		render(<LinkedAccountsSection />, { wrapper: Providers });

		fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

		expect((await screen.findByRole("alert")).textContent).toBe("Sign-in with this provider is not available");
		expect(screen.getByRole("button", { name: "Continue with Google" })).toHaveProperty("disabled", false);
	});

	it("unlinks nothing when the confirmation is cancelled", async () => {
		render(<LinkedAccountsSection />, { wrapper: Providers });

		fireEvent.click(screen.getByRole("button", { name: "Unlink GitHub" }));
		const dialog = await screen.findByRole("alertdialog");
		expect(within(dialog).getByText("Unlink GitHub?")).toBeDefined();
		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
		expect(mocks.unlink).not.toHaveBeenCalled();
	});

	it("unlinks only after the person confirms, then reloads the list", async () => {
		mocks.unlink.mockResolvedValue(envelopeFixture({ message: "Account unlinked" }));
		const toastSuccess = vi.spyOn(toastMessage, "success").mockReturnValue("toast");
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");
		render(<LinkedAccountsSection />, { wrapper: Providers });

		fireEvent.click(screen.getByRole("button", { name: "Unlink Google" }));
		const dialog = await screen.findByRole("alertdialog");
		fireEvent.click(within(dialog).getByRole("button", { name: LINKED_ACCOUNTS_LABELS.unlinkConfirm }));

		await waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: LINKED_ACCOUNTS_LABELS.unlinkedTitle });
		});
		expect(mocks.unlink).toHaveBeenCalledWith({ identityId: GOOGLE.id });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ["auth", "social-identities"] });
		toastSuccess.mockRestore();
	});

	it("keeps the dialog open with the API's reason when unlinking fails", async () => {
		mocks.unlink.mockRejectedValue(new Error("Linked account not found"));
		mocks.unlinkError.mockReturnValue(new Error("Linked account not found"));
		render(<LinkedAccountsSection />, { wrapper: Providers });

		fireEvent.click(screen.getByRole("button", { name: "Unlink Google" }));
		const dialog = await screen.findByRole("alertdialog");
		fireEvent.click(within(dialog).getByRole("button", { name: LINKED_ACCOUNTS_LABELS.unlinkConfirm }));

		expect(await within(dialog).findByText("Linked account not found")).toBeDefined();
	});
});
