// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { UserResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { envelopeFixture, userFixture } from "../../../../../testing/auth-fixtures";
import { EmailVerificationPanel } from "../verification-panel";

type Resend = (input: { readonly email: string }) => Promise<{ readonly data: { readonly message: string } }>;

interface PanelMocks {
	readonly user: { current: UserResponse | null };
	readonly resend: Mock<Resend>;
}

const mocks = vi.hoisted((): PanelMocks => ({ user: { current: null }, resend: vi.fn<Resend>() }));

vi.mock("../../index", () => ({
	useAuth: (): object => ({
		user: mocks.user.current,
		api: { auth: { resendVerification: { useMutation: (): object => ({ mutateAsync: mocks.resend }) } } },
	}),
}));

function renderPanel(user: UserResponse | null): ReturnType<typeof render> {
	mocks.user.current = user;
	return render(
		<UiKitTestProviders>
			<EmailVerificationPanel />
		</UiKitTestProviders>,
	);
}

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("EmailVerificationPanel", () => {
	it("draws nothing while signed out", () => {
		expect(renderPanel(null).container.innerHTML).toBe("");
	});

	it("shows a verified address as verified, with nothing to resend", () => {
		renderPanel(userFixture({ isEmailVerified: true }));

		expect(screen.getByText("Verified")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Resend verification email" })).toBeNull();
	});

	it("resends the link for an unverified address and shows the API's answer", async () => {
		mocks.resend.mockResolvedValue(envelopeFixture({ message: "Check your inbox." }));
		const user = userFixture({ isEmailVerified: false });
		renderPanel(user);

		fireEvent.click(screen.getByRole("button", { name: "Resend verification email" }));

		expect(await screen.findByText("Check your inbox.")).toBeTruthy();
		expect(mocks.resend).toHaveBeenCalledWith({ email: user.email });
	});

	it("shows why a resend failed", async () => {
		mocks.resend.mockRejectedValue(new Error("Too many requests"));
		renderPanel(userFixture({ isEmailVerified: false }));

		fireEvent.click(screen.getByRole("button", { name: "Resend verification email" }));

		expect(await screen.findByText("Too many requests")).toBeTruthy();
	});
});
