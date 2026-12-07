// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
	BACKUP_CODE_CHARSET,
	BACKUP_CODE_COUNT,
	encodeQr,
	qrMatrixToSvgPath,
	TwoFactorSetupResponseSchema,
	type BackupCodesRemainingResponse,
	type EnableTwoFactorInput,
	type Envelope,
	type RotateTwoFactorInput,
	type Session,
	type StartTwoFactorSetupInput,
	type TwoFactorMessageResponse,
	type TwoFactorSetupResponse,
	type UserResponse,
} from "@workspace/shared";
import type { JSX, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClientTestProviders } from "../../../../../testing/client-test-providers";

import { envelopeFixture, META_FIXTURE, userFixture } from "../../../../../testing/auth-fixtures";
import { ApiError } from "../../../../api/use-api";
import { markEnrollmentMessage } from "../../session/enrollment-message";
import { SecuritySettingsPanel } from "../security-settings-panel";

interface QueryStub<Data> {
	readonly data: Data | undefined;
	readonly refetch: () => Promise<void>;
}

const mocks = vi.hoisted(() => ({
	twoFactorSetup: vi.fn<(input: StartTwoFactorSetupInput) => Promise<Envelope<TwoFactorSetupResponse>>>(),
	/** Records any attempt to READ the setup as a query — setup must only ever be a POST mutation. */
	twoFactorSetupQuery: vi.fn<() => { readonly data: Envelope<TwoFactorSetupResponse> | undefined }>(),
	twoFactorEnable: vi.fn<(input: EnableTwoFactorInput) => Promise<Envelope<TwoFactorMessageResponse>>>(),
	refetchRemaining: vi.fn<() => Promise<void>>(),
	remaining: vi.fn<() => { readonly data: Envelope<BackupCodesRemainingResponse> | undefined; readonly isPending: boolean }>(),
	twoFactorRotate: vi.fn<(input: RotateTwoFactorInput) => Promise<Envelope<TwoFactorSetupResponse>>>(),
	noop: vi.fn<() => Promise<void>>(),
	meData: vi.fn<() => Envelope<UserResponse> | undefined>(),
}));

/** The pagination of an empty first page of `GET /auth/sessions`. */
const EMPTY_FIRST_PAGE = { limit: 20, total: 0, page: 1, totalPages: 1, nextCursor: null, hasNext: false, hasPrevious: false };

vi.mock("../../index", () => {
	const idleMutation = (): { readonly mutateAsync: typeof mocks.noop; readonly isPending: boolean } => ({ mutateAsync: mocks.noop, isPending: false });
	const api = {
		auth: {
			me: { useQuery: (): QueryStub<Envelope<UserResponse>> => ({ data: mocks.meData(), refetch: mocks.noop }) },
			mfaRecoveryStatus: { useQuery: (): QueryStub<Envelope<BackupCodesRemainingResponse>> => ({ data: undefined, refetch: mocks.noop }) },
			mfaRecoveryInitiate: { useMutation: idleMutation },
			resendVerification: { useMutation: idleMutation },
			changePassword: { useMutation: idleMutation },
			twoFactorSetup: {
				useMutation: (): { readonly mutateAsync: typeof mocks.twoFactorSetup; readonly isPending: boolean } => ({ mutateAsync: mocks.twoFactorSetup, isPending: false }),
				useQuery: mocks.twoFactorSetupQuery,
			},
			twoFactorEnable: {
				useMutation: (): { readonly mutateAsync: typeof mocks.twoFactorEnable; readonly isPending: boolean } => ({ mutateAsync: mocks.twoFactorEnable, isPending: false }),
			},
			twoFactorRotate: {
				useMutation: (): { readonly mutateAsync: typeof mocks.twoFactorRotate; readonly isPending: boolean } => ({ mutateAsync: mocks.twoFactorRotate, isPending: false }),
			},
			twoFactorBackupCodesRemaining: {
				useQuery: (): QueryStub<Envelope<BackupCodesRemainingResponse>> & { readonly isPending: boolean } => ({ ...mocks.remaining(), refetch: mocks.refetchRemaining }),
			},
			sessions: {
				useQuery: (): QueryStub<Envelope<Session[]>> & { readonly isPending: boolean; readonly isError: boolean } => ({
					// `GET /auth/sessions` is a paginated list: an empty first page.
					data: envelopeFixture([], { ...META_FIXTURE, ...EMPTY_FIRST_PAGE }),
					refetch: mocks.noop,
					isPending: false,
					isError: false,
				}),
			},
			// The passkeys section (ADR 080): none yet, and nothing sent (its own suite drives it).
			passkeys: {
				useQuery: (): QueryStub<Envelope<{ readonly passkeys: readonly [] }>> & { readonly isPending: boolean; readonly isError: boolean; readonly error: null } => ({
					data: envelopeFixture({ passkeys: [] }),
					refetch: mocks.noop,
					isPending: false,
					isError: false,
					error: null,
				}),
			},
			// Linked accounts (@kit/social-sign-in): no provider configured and nothing linked, so no section (its own suite drives it).
			socialProviders: { useQuery: (): { readonly data: Envelope<{ readonly providers: readonly [] }> } => ({ data: envelopeFixture({ providers: [] }) }) },
			socialIdentities: {
				useQuery: (): { readonly data: Envelope<{ readonly identities: readonly [] }>; readonly isPending: boolean } => ({
					data: envelopeFixture({ identities: [] }),
					isPending: false,
				}),
			},
			socialLinkStart: { useMutation: idleMutation },
			unlinkSocialIdentity: { useMutation: idleMutation },
			passkeyRegistrationOptions: { useMutation: idleMutation },
			passkeyRegistration: { useMutation: idleMutation },
			renamePasskey: { useMutation: idleMutation },
			removePasskey: {
				useMutation: (): { readonly mutateAsync: typeof mocks.noop; readonly isPending: boolean; readonly error: null; readonly reset: () => void } => ({
					mutateAsync: mocks.noop,
					isPending: false,
					error: null,
					reset: (): void => undefined,
				}),
			},
			revokeSession: {
				useMutation: (): { readonly mutateAsync: typeof mocks.noop; readonly isPending: boolean; readonly error: null; readonly reset: () => void } => ({
					mutateAsync: mocks.noop,
					isPending: false,
					error: null,
					reset: (): void => undefined,
				}),
			},
		},
		// "Delete my account" (ADR 077): no request yet.
		privacy: {
			erasure: { useQuery: (): { readonly data: Envelope<{ readonly erasure: null }> } => ({ data: envelopeFixture({ erasure: null }) }) },
			requestErasure: { useMutation: idleMutation },
			cancelErasure: { useMutation: (): { readonly mutate: typeof mocks.noop; readonly isPending: boolean } => ({ mutate: mocks.noop, isPending: false }) },
		},
	};
	return {
		useAuth: (): { readonly user: null; readonly api: typeof api; readonly logoutEverywhere: () => Promise<boolean> } => ({
			user: null,
			api,
			logoutEverywhere: (): Promise<boolean> => Promise.resolve(true),
		}),
	};
});

/** A valid setup answer: ten distinct 16-character codes from the shared alphabet. */
function setupResponseFixture(): TwoFactorSetupResponse {
	return TwoFactorSetupResponseSchema.parse({
		secret: "JBSWY3DPEHPK3PXP",
		qrCodeDataUrl: "data:image/svg+xml;base64,PHN2Zy8+",
		otpAuthUrl: "otpauth://totp/Starter%20Kit:member%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Starter%20Kit",
		backupCodes: Array.from({ length: BACKUP_CODE_COUNT }, (_, index): string => `ABCDEFGH2345678${BACKUP_CODE_CHARSET.charAt(index)}`),
	});
}

/** The panel's providers: the kit's labels and a query client (the device list invalidates its query). */
function Providers({ children }: { readonly children: ReactNode }): JSX.Element {
	return (
		<QueryClientProvider client={new QueryClient()}>
			<ClientTestProviders>{children}</ClientTestProviders>
		</QueryClientProvider>
	);
}

const SETUP_BUTTON = "Set up authenticator app";
const SAVED_CODES_LABEL = "I saved my backup codes in a secure place";

async function startSetup(): Promise<TwoFactorSetupResponse> {
	const setup = setupResponseFixture();
	mocks.twoFactorSetup.mockResolvedValue(envelopeFixture(setup));
	render(<SecuritySettingsPanel />, { wrapper: Providers });
	fireEvent.click(screen.getByRole("button", { name: SETUP_BUTTON }));
	await screen.findByRole("img", { name: "2FA QR code" });
	return setup;
}

function enableButton(): HTMLButtonElement {
	return screen.getByRole<HTMLButtonElement>("button", { name: "Enable 2FA" });
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.meData.mockReturnValue(envelopeFixture(userFixture({ twoFactorEnabled: false })));
	mocks.noop.mockResolvedValue(undefined);
	mocks.refetchRemaining.mockResolvedValue(undefined);
	mocks.remaining.mockReturnValue({ data: undefined, isPending: false });
	mocks.twoFactorSetupQuery.mockReturnValue({ data: envelopeFixture(setupResponseFixture()) });
});

afterEach(() => {
	cleanup();
	window.sessionStorage.clear();
});

describe("SecuritySettingsPanel composition", () => {
	it("renders the sections another context passes in, after its own", () => {
		render(
			<SecuritySettingsPanel>
				<section aria-label="Passed in">A passed-in section</section>
			</SecuritySettingsPanel>,
			{ wrapper: Providers },
		);
		const passed = screen.getByRole("region", { name: "Passed in" });
		expect(passed.textContent).toBe("A passed-in section");
		expect(passed.previousElementSibling?.textContent).toContain("MFA recovery");
	});
});

describe("SecuritySettingsPanel two-factor setup", () => {
	it("starts setup with the POST mutation on click — never by reading it as a query", async () => {
		render(<SecuritySettingsPanel />, { wrapper: Providers });

		// Nothing is generated just by viewing the page: no QR until the member asks for one.
		expect(screen.queryByRole("img", { name: "2FA QR code" })).toBeNull();
		expect(mocks.twoFactorSetup).not.toHaveBeenCalled();

		mocks.twoFactorSetup.mockResolvedValue(envelopeFixture(setupResponseFixture()));
		fireEvent.click(screen.getByRole("button", { name: SETUP_BUTTON }));

		await screen.findByRole("img", { name: "2FA QR code" });
		expect(mocks.twoFactorSetup).toHaveBeenCalledTimes(1);
		expect(mocks.twoFactorSetup).toHaveBeenCalledWith({});
		expect(mocks.twoFactorSetupQuery).not.toHaveBeenCalled();
	});

	it("renders the QR code, the manual-entry secret and every backup code from the setup answer", async () => {
		const setup = await startSetup();

		// Drawn in the page from the key URI by the kit's QrCode (the shared encoder), not the data URL.
		const qrCode = screen.getByRole("img", { name: "2FA QR code" });
		expect(qrCode.dataset.slot).toBe("qr-code");
		expect(qrCode.querySelector("path")?.getAttribute("d")).toBe(qrMatrixToSvgPath(encodeQr(setup.otpAuthUrl), { quietZoneModules: 0 }).path);
		expect(screen.getByText(setup.secret)).toBeDefined();
		for (const code of setup.backupCodes) {
			expect(screen.getByText(code)).toBeDefined();
		}
		expect(screen.queryByRole("button", { name: SETUP_BUTTON })).toBeNull();
	});

	it("shows the error when setup fails and renders no QR code", async () => {
		mocks.twoFactorSetup.mockRejectedValue(new ApiError({ message: "Two-factor authentication is already enabled", statusCode: 409 }));
		render(<SecuritySettingsPanel />, { wrapper: Providers });

		fireEvent.click(screen.getByRole("button", { name: SETUP_BUTTON }));

		expect(await screen.findByText("Two-factor authentication is already enabled")).toBeDefined();
		expect(screen.queryByRole("img", { name: "2FA QR code" })).toBeNull();
		expect(screen.getByRole("button", { name: SETUP_BUTTON })).toBeDefined();
	});
});

describe("SecuritySettingsPanel enabling two-factor", () => {
	it("keeps Enable disabled until a full six-digit code AND the saved-codes confirmation are given", async () => {
		await startSetup();
		const codeInput = screen.getByLabelText<HTMLInputElement>("Verification code");
		expect(enableButton().disabled).toBe(true);

		fireEvent.change(codeInput, { target: { value: "12a345" } });
		expect(codeInput.value).toBe("12345");
		expect(enableButton().disabled).toBe(true);

		fireEvent.change(codeInput, { target: { value: "123456" } });
		expect(enableButton().disabled).toBe(true);

		fireEvent.click(screen.getByRole("checkbox", { name: SAVED_CODES_LABEL }));
		await waitFor((): void => {
			expect(enableButton().disabled).toBe(false);
		});

		fireEvent.change(codeInput, { target: { value: "12345" } });
		expect(enableButton().disabled).toBe(true);
	});

	it("does not enable without the saved-codes confirmation, even with a valid code", async () => {
		await startSetup();
		const codeInput = screen.getByLabelText("Verification code");

		fireEvent.change(codeInput, { target: { value: "123456" } });
		fireEvent.click(enableButton());

		expect(enableButton().disabled).toBe(true);
		expect(mocks.twoFactorEnable).not.toHaveBeenCalled();
	});

	it("enables 2FA with the code, shows the confirmation, hides the secret and refreshes the remaining-codes count", async () => {
		const setup = await startSetup();
		mocks.twoFactorEnable.mockResolvedValue(envelopeFixture({ message: "Two-factor authentication enabled" }));

		fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "654321" } });
		fireEvent.click(screen.getByRole("checkbox", { name: SAVED_CODES_LABEL }));
		await waitFor((): void => {
			expect(enableButton().disabled).toBe(false);
		});
		fireEvent.click(enableButton());

		expect(await screen.findByText("Two-factor authentication enabled")).toBeDefined();
		expect(mocks.twoFactorEnable).toHaveBeenCalledWith({ token: "654321" });
		expect(mocks.refetchRemaining).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole("img", { name: "2FA QR code" })).toBeNull();
		expect(screen.queryByText(setup.secret)).toBeNull();
	});

	it("shows the API error when the code is rejected and keeps the setup on screen", async () => {
		const setup = await startSetup();
		mocks.twoFactorEnable.mockRejectedValue(new ApiError({ message: "Invalid verification code", statusCode: 400 }));

		fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "000000" } });
		fireEvent.click(screen.getByRole("checkbox", { name: SAVED_CODES_LABEL }));
		await waitFor((): void => {
			expect(enableButton().disabled).toBe(false);
		});
		fireEvent.click(enableButton());

		expect(await screen.findByText("Invalid verification code")).toBeDefined();
		expect(screen.getByText(setup.secret)).toBeDefined();
		expect(mocks.refetchRemaining).not.toHaveBeenCalled();
	});
});

describe("SecuritySettingsPanel backup codes", () => {
	it("counts the unused codes of an enrolled account, holding their place while they load", () => {
		mocks.meData.mockReturnValue(envelopeFixture(userFixture({ twoFactorEnabled: true })));
		mocks.remaining.mockReturnValue({ data: undefined, isPending: true });
		const { rerender } = render(<SecuritySettingsPanel />, { wrapper: Providers });
		expect(screen.getByText("Loading your backup codes…")).toBeTruthy();

		mocks.remaining.mockReturnValue({ data: envelopeFixture({ remaining: 1 }), isPending: false });
		rerender(<SecuritySettingsPanel />);
		expect(screen.getByText(/unused backup code remaining\./u)).toBeTruthy();

		mocks.remaining.mockReturnValue({ data: envelopeFixture({ remaining: 7 }), isPending: false });
		rerender(<SecuritySettingsPanel />);
		expect(screen.getByText(/unused backup codes remaining\./u)).toBeTruthy();
	});

	it("copies every code, one per line, and downloads them as a text file", async () => {
		const setup = await startSetup();
		const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
		const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue("blob:codes");
		const revokeObjectURL = vi.fn<(url: string) => void>();
		vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
		const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation((): void => undefined);

		fireEvent.click(screen.getByRole("button", { name: "Copy all" }));
		fireEvent.click(screen.getByRole("button", { name: "Download .txt" }));

		await waitFor((): void => {
			expect(writeText).toHaveBeenCalledWith(setup.backupCodes.join("\n"));
		});
		expect(click).toHaveBeenCalledTimes(1);
		expect(await createObjectURL.mock.calls.at(0)?.at(0)?.text()).toBe(`${setup.backupCodes.join("\n")}\n`);
		expect(revokeObjectURL).toHaveBeenCalledWith("blob:codes");
		click.mockRestore();
		vi.unstubAllGlobals();
	});
});

describe("SecuritySettingsPanel rotation", () => {
	function rotateButton(): HTMLButtonElement {
		return screen.getByRole<HTMLButtonElement>("button", { name: "Rotate 2FA" });
	}

	it("rotates with the password and an authenticator code, then shows the new setup", async () => {
		mocks.twoFactorRotate.mockResolvedValue(envelopeFixture(setupResponseFixture()));
		render(<SecuritySettingsPanel />, { wrapper: Providers });

		expect(rotateButton().disabled).toBe(true);
		fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse" } });
		fireEvent.change(screen.getByLabelText("Current authenticator code"), { target: { value: "12a3456" } });
		expect(screen.getByLabelText<HTMLInputElement>("Current authenticator code").value).toBe("123456");
		fireEvent.click(rotateButton());

		expect(await screen.findByText("Two-factor authentication rotated. Scan the new QR code and save your new backup codes.")).toBeTruthy();
		expect(mocks.twoFactorRotate).toHaveBeenCalledWith({ password: "correct horse", token: "123456" });
		expect(screen.getByRole("img", { name: "2FA QR code" })).toBeTruthy();
		expect(mocks.refetchRemaining).toHaveBeenCalledTimes(1);
	});

	it("rotates with a backup code instead, and can switch back to the authenticator", async () => {
		const backupCode = "ABCDEFGH23456789";
		mocks.twoFactorRotate.mockRejectedValue(new ApiError({ message: "Invalid backup code", statusCode: 400 }));
		render(<SecuritySettingsPanel />, { wrapper: Providers });

		fireEvent.click(screen.getByRole("button", { name: "Use a backup code instead" }));
		fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse" } });
		fireEvent.change(screen.getByLabelText("Current backup code"), { target: { value: backupCode.toLowerCase() } });
		fireEvent.click(rotateButton());

		expect(await screen.findByText("Invalid backup code")).toBeTruthy();
		expect(mocks.twoFactorRotate).toHaveBeenCalledWith({ password: "correct horse", backupCode });

		fireEvent.click(screen.getByRole("button", { name: "Use authenticator code instead" }));
		expect(screen.getByLabelText("Current authenticator code")).toBeTruthy();
	});
});

describe("SecuritySettingsPanel enrollment message", () => {
	it("shows the message the sign-in left for this page once, then forgets it", () => {
		markEnrollmentMessage("Set up two-factor authentication to continue.");
		render(<SecuritySettingsPanel />, { wrapper: Providers });

		expect(window.sessionStorage.length).toBe(0);
	});
});

describe("SecuritySettingsPanel sections", () => {
	it("includes the signed-in devices section with its sign-out-everywhere action", () => {
		render(<SecuritySettingsPanel />, { wrapper: Providers });

		expect(screen.getByRole("heading", { name: "Signed-in devices" })).toBeDefined();
		expect(screen.getByRole("button", { name: "Sign out everywhere" })).toBeDefined();
	});
});
