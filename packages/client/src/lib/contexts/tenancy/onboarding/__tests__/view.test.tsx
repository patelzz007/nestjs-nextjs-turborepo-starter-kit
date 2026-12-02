// @vitest-environment jsdom
// The merchant onboarding wizard from the invite link: the invite is checked first (an expired or unknown one ends
// the flow), each step validates before it moves on, and the application is completed then its documents are sent
// (stubbed here — the upload itself is multipart-submit.test.ts's). A failure ends the flow, or stays on the step.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { epochMs, type Envelope, type MerchantOnboardingInvitePreview } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { envelopeFixture } from "../../../../../testing/auth-fixtures";
import { ApiError } from "../../../../api/use-api";
import { MerchantOnboardingView } from "../view";

type Validate = (input: { readonly token: string }) => Promise<Envelope<MerchantOnboardingInvitePreview>>;
type Complete = (input: object) => Promise<Envelope<{ readonly businessName: string }>>;
type SubmitDocuments = (...args: readonly object[]) => Promise<void>;

interface ViewMocks {
	readonly validate: Mock<Validate>;
	readonly complete: Mock<Complete>;
	readonly submitDocuments: Mock<SubmitDocuments>;
}

const mocks = vi.hoisted((): ViewMocks => ({ validate: vi.fn<Validate>(), complete: vi.fn<Complete>(), submitDocuments: vi.fn<SubmitDocuments>() }));

vi.mock("../../../identity/index", async (importOriginal) => {
	const api = { tenants: { onboarding: { validate: { mutate: mocks.validate }, complete: { mutate: mocks.complete } } } };
	return { ...(await importOriginal<typeof import("../../../identity/index")>()), useAuth: (): { readonly api: typeof api } => ({ api }) };
});
vi.mock("../../kyb/multipart", () => ({ submitMerchantOnboardingDocuments: mocks.submitDocuments }));

const TOKEN = "invite-token-123456";
const INVITE: MerchantOnboardingInvitePreview = {
	email: "owner@acme.example",
	businessName: "Acme Coffee",
	city: "KUALA_LUMPUR",
	expiresAt: epochMs(1_786_428_000_000),
	hasExistingAccount: false,
};

function renderView(): void {
	render(
		<UiKitTestProviders>
			<MerchantOnboardingView token={TOKEN} />
		</UiKitTestProviders>,
	);
}

function type(label: string | RegExp, value: string): void {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function continueStep(): void {
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

async function startWizard(): Promise<void> {
	renderView();
	await screen.findByRole("heading", { name: "Tell us about your business" });
}

function fillStores(): void {
	type("Store address", "1 Jalan Ampang");
	type("Contact phone", "+60312345678");
}

function fillRegistration(): void {
	type("SSM / registration number", "202601000001");
	type("Tax ID", "C1234567890");
	type("Primary document type", "SSM certificate");
}

function addDocument(): void {
	const input = document.querySelector<HTMLInputElement>('input[type="file"]');
	if (input === null) {
		throw new Error("No file input");
	}
	fireEvent.change(input, { target: { files: [new File(["%PDF-1.7"], "ssm.pdf", { type: "application/pdf" })] } });
}

/** Fills every step up to the owner account. */
async function reachAccount(): Promise<void> {
	await startWizard();
	continueStep();
	fillStores();
	continueStep();
	fillRegistration();
	continueStep();
	addDocument();
	continueStep();
	await screen.findByRole("heading", { name: "Create your owner login" });
}

function submitAccount(): void {
	type("Your full name", "Ada Lovelace");
	type("Create a password", "Correct-Horse-9!");
	fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
}

function alertText(): string {
	return screen.getAllByRole("alert").at(0)?.textContent ?? "";
}

beforeEach((): void => {
	mocks.validate.mockResolvedValue(envelopeFixture(INVITE));
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantOnboardingView — the invite", () => {
	it("checks the invite, then opens the wizard with the business name filled in", async () => {
		await startWizard();

		expect(mocks.validate).toHaveBeenCalledWith({ token: TOKEN });
		expect(screen.getByLabelText<HTMLInputElement>("Registered legal name").value).toBe("Acme Coffee");
		expect(screen.getByText("Step 1 of 5")).toBeTruthy();
	});

	it.each([
		["MERCHANT_INVITE_EXPIRED", "This invite has expired"],
		["MERCHANT_INVITE_NOT_FOUND", "Invite unavailable"],
	])("ends the flow for an invite the API answers %s", async (code: string, title: string) => {
		mocks.validate.mockRejectedValue(new ApiError({ message: "Invite problem", statusCode: 410, error: code }));
		renderView();

		expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
		expect(screen.getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe("/auth/login");
	});

	it.each([
		["answered", (): Promise<Envelope<MerchantOnboardingInvitePreview>> => Promise.resolve(envelopeFixture(INVITE))],
		["failed", (): Promise<Envelope<MerchantOnboardingInvitePreview>> => Promise.reject(new Error("Network down"))],
	])("ignores an invite check that %s after the page was left", async (_case: string, answer: () => Promise<Envelope<MerchantOnboardingInvitePreview>>) => {
		let settle: () => void = (): void => undefined;
		mocks.validate.mockReturnValue(
			new Promise((resolve: (value: Envelope<MerchantOnboardingInvitePreview>) => void, reject: (reason: Error) => void): void => {
				settle = (): void => {
					answer().then(resolve, reject);
				};
			}),
		);
		const { unmount } = render(<MerchantOnboardingView token={TOKEN} />, { wrapper: UiKitTestProviders });

		unmount();
		settle();

		await waitFor((): void => {
			expect(mocks.validate).toHaveBeenCalledTimes(1);
		});
	});

	it("explains any other failure to check the invite", async () => {
		mocks.validate.mockRejectedValue(new Error("Network down"));
		renderView();

		expect(await screen.findByRole("heading", { name: "Invite unavailable" })).toBeTruthy();
		expect(screen.queryByText("This invite link is invalid or has expired.")).toBeNull();
	});
});

describe("MerchantOnboardingView — the steps", () => {
	it("validates the legal name, then moves to the stores", async () => {
		await startWizard();
		fireEvent.click(screen.getByRole("radio", { checked: false, name: /^Restaurant/u }));
		type("Registered legal name", "x".repeat(201));

		continueStep();
		expect(alertText()).not.toBe("");

		type("Registered legal name", "Acme Coffee Sdn Bhd");
		continueStep();
		expect(screen.getByRole("heading", { name: "Add your store locations" })).toBeTruthy();
	});

	it("validates the primary store and each extra store, and lets one be removed", async () => {
		await startWizard();
		continueStep();
		type("Store address", "1 Jalan Ampang");
		type("Contact phone", "123");

		continueStep();
		expect(alertText()).not.toBe("");

		type("Contact phone", "+60312345678");
		fireEvent.click(screen.getByRole("button", { name: "Add store" }));
		const [, extraName] = screen.getAllByLabelText("Store name");
		if (extraName === undefined) {
			throw new Error("No extra store");
		}
		fireEvent.change(extraName, { target: { value: "Acme Coffee — Bangsar" } });
		type("Address", "2 Jalan Telawi");
		type("Contact phone (optional)", "9".repeat(21));
		continueStep();
		expect(alertText()).not.toBe("");

		type("Contact phone (optional)", "");
		continueStep();
		expect(screen.getByRole("heading", { name: "Add registration details" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		expect(screen.getAllByLabelText("Store name")).toHaveLength(1);
	});

	it("renames the primary store, and edits one extra store without touching the other", async () => {
		await startWizard();
		continueStep();

		const [primaryName] = screen.getAllByLabelText("Store name");
		if (primaryName === undefined) {
			throw new Error("No primary store");
		}
		fireEvent.change(primaryName, { target: { value: "Acme Coffee — KLCC" } });
		fireEvent.click(screen.getByRole("button", { name: "Add store" }));
		fireEvent.click(screen.getByRole("button", { name: "Add store" }));
		const [, first, second] = screen.getAllByLabelText<HTMLInputElement>("Store name");
		if (first === undefined || second === undefined) {
			throw new Error("No extra stores");
		}
		fireEvent.change(second, { target: { value: "Acme Coffee — Bangsar" } });

		expect(screen.getAllByLabelText<HTMLInputElement>("Store name").map((input) => input.value)).toEqual(["Acme Coffee — KLCC", first.value, "Acme Coffee — Bangsar"]);
	});

	it("validates the registration details, needs a document, and goes back step by step", async () => {
		await startWizard();
		continueStep();
		fillStores();
		continueStep();
		fillRegistration();
		type("Tax ID", "C".repeat(101));

		continueStep();
		expect(alertText()).not.toBe("");

		type("Tax ID", "C1234567890");
		continueStep();
		expect(screen.getByRole("heading", { name: "Upload supporting documents" })).toBeTruthy();

		continueStep();
		expect(screen.getAllByText("Upload at least one business registration document.").length).toBeGreaterThan(0);

		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		expect(screen.getByRole("heading", { name: "Add registration details" })).toBeTruthy();
	});

	it("asks an owner who already has an account for that account's password", async () => {
		mocks.validate.mockResolvedValue(envelopeFixture({ ...INVITE, hasExistingAccount: true }));
		await reachAccount();

		expect(screen.getByLabelText("Account password").getAttribute("autocomplete")).toBe("current-password");
		expect(screen.getByText("Enter your existing password to link this merchant application.")).toBeTruthy();
	});

	it("checks the owner account before it submits", async () => {
		await reachAccount();
		type("Your full name", "A");
		type("Create a password", "Correct-Horse-9!");

		fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));

		expect(alertText()).not.toBe("");
		expect(mocks.complete).not.toHaveBeenCalled();
	});
});

describe("MerchantOnboardingView — submitting", () => {
	it("completes the application, sends its documents and confirms the submission", async () => {
		mocks.complete.mockResolvedValue(envelopeFixture({ businessName: "Acme Coffee Sdn Bhd" }));
		mocks.submitDocuments.mockResolvedValue(undefined);
		await reachAccount();

		submitAccount();

		expect(await screen.findByRole("heading", { name: "Submitted for review" })).toBeTruthy();
		expect(screen.getByText("Acme Coffee Sdn Bhd")).toBeTruthy();
		expect(mocks.complete).toHaveBeenCalledWith(expect.objectContaining({ token: TOKEN, fullName: "Ada Lovelace", category: "cafe", registrationNo: "202601000001" }));
		expect(mocks.submitDocuments).toHaveBeenCalledWith(expect.anything(), TOKEN, expect.any(Array));
	});

	it("ends the flow when the invite turned out not to exist", async () => {
		mocks.complete.mockRejectedValue(new ApiError({ message: "Not found", statusCode: 404, error: "MERCHANT_INVITE_NOT_FOUND" }));
		await reachAccount();

		submitAccount();

		expect(await screen.findByRole("heading", { name: "Invite unavailable" })).toBeTruthy();
	});

	it("goes straight to the documents when the application was already submitted, naming the business from the invite", async () => {
		mocks.complete.mockRejectedValue(new ApiError({ message: "Already used", statusCode: 409, error: "MERCHANT_INVITE_UNAVAILABLE" }));
		mocks.submitDocuments.mockResolvedValue(undefined);
		await reachAccount();

		submitAccount();

		expect(await screen.findByRole("heading", { name: "Submitted for review" })).toBeTruthy();
		expect(screen.getByText("Acme Coffee")).toBeTruthy();
		expect(mocks.submitDocuments).toHaveBeenCalledTimes(1);
	});

	it("sends the extra stores with the application", async () => {
		mocks.complete.mockResolvedValue(envelopeFixture({ businessName: "Acme Coffee" }));
		mocks.submitDocuments.mockResolvedValue(undefined);
		await startWizard();
		continueStep();
		fillStores();
		fireEvent.click(screen.getByRole("button", { name: "Add store" }));
		const [, extraName] = screen.getAllByLabelText("Store name");
		if (extraName === undefined) {
			throw new Error("No extra store");
		}
		fireEvent.change(extraName, { target: { value: "Acme Coffee — Bangsar" } });
		type("Address", "2 Jalan Telawi");
		continueStep();
		fillRegistration();
		continueStep();
		addDocument();
		continueStep();
		await screen.findByRole("heading", { name: "Create your owner login" });

		submitAccount();

		await waitFor((): void => {
			expect(mocks.complete).toHaveBeenCalledWith(expect.objectContaining({ additionalLocations: [expect.objectContaining({ name: "Acme Coffee — Bangsar" })] }));
		});
	});

	it("ends the flow when the invite expired meanwhile", async () => {
		mocks.complete.mockRejectedValue(new ApiError({ message: "Expired", statusCode: 410, error: "MERCHANT_INVITE_EXPIRED" }));
		await reachAccount();

		submitAccount();

		expect(await screen.findByRole("heading", { name: "This invite has expired" })).toBeTruthy();
	});

	it("sends a member to their account when the link no longer takes documents", async () => {
		mocks.complete.mockResolvedValue(envelopeFixture({ businessName: "Acme Coffee" }));
		mocks.submitDocuments.mockRejectedValue(new ApiError({ message: "Closed", statusCode: 409, error: "MERCHANT_ONBOARDING_DOCUMENTS_CLOSED" }));
		await reachAccount();

		submitAccount();

		expect(await screen.findByRole("heading", { name: "Upload your documents from your account" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
	});

	it("stays on the step with the reason when the documents failed, and only resends them on retry", async () => {
		mocks.complete.mockResolvedValue(envelopeFixture({ businessName: "Acme Coffee" }));
		mocks.submitDocuments.mockRejectedValueOnce(new Error("Upload interrupted"));
		await reachAccount();

		submitAccount();
		await waitFor((): void => {
			expect(alertText()).not.toBe("");
		});
		expect(screen.getByRole("heading", { name: "Create your owner login" })).toBeTruthy();

		mocks.submitDocuments.mockResolvedValueOnce(undefined);
		fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));

		expect(await screen.findByRole("heading", { name: "Submitted for review" })).toBeTruthy();
		expect(mocks.complete).toHaveBeenCalledTimes(1);
		expect(screen.getByText("Acme Coffee")).toBeTruthy();
	});
});
