// @vitest-environment jsdom
// The docs sync setup card: each server setting reads Ready or Not set, and while Notion's verification token waits,
// the operator reveals it, copies it, and hears why it could not be read.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { PERMISSION, type DocsSyncOverview } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocsSyncSetup } from "../docs-sync-setup";

/** The reveal mutation's handlers, as the panel last registered them. */
interface RevealHandlers {
	onSuccess: ((result: { readonly data: { readonly verificationToken: string } }) => void) | undefined;
	onError: ((error: Error) => void) | undefined;
}

const handlers = vi.hoisted((): RevealHandlers => ({ onSuccess: undefined, onError: undefined }));
const { reveal, toastSuccess, toastFailure } = vi.hoisted(() => ({
	reveal: vi.fn<(input: object) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	toastFailure: vi.fn<(title: string, error: Error) => void>(),
}));

vi.mock("@workspace/ui/components/toast", async (importOriginal: () => Promise<object>) => ({
	...(await importOriginal()),
	toastMessage: { success: toastSuccess, error: vi.fn() },
}));
vi.mock("@/lib/api/mutation-error", () => ({ toastMutationError: toastFailure }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			docsPublishing: {
				revealHandshake: {
					useMutation: (registered: RevealHandlers): object => {
						handlers.onSuccess = registered.onSuccess;
						handlers.onError = registered.onError;
						return { mutate: reveal, isPending: false };
					},
				},
			},
		},
	}),
}));

const OVERVIEW: DocsSyncOverview = {
	webhookConfigured: true,
	dispatchConfigured: false,
	reportingConfigured: false,
	handshakePending: true,
	latestRun: null,
	latestGoodRun: null,
};

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach((): void => {
	writeText.mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

function renderSetup(overview: DocsSyncOverview): void {
	render(
		<SessionAbilityProvider capabilities={[PERMISSION.DOCS_SYNC.READ]} namespace="platform">
			<DocsSyncSetup overview={overview} />
		</SessionAbilityProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

describe("DocsSyncSetup", () => {
	it("says which settings are ready, with no token panel when none waits", () => {
		renderSetup({ ...OVERVIEW, handshakePending: false });

		expect(screen.getAllByText("Ready")).toHaveLength(1);
		expect(screen.getAllByText("Not set")).toHaveLength(2);
		expect(screen.queryByRole("button", { name: "Show token" })).toBeNull();
	});

	it("reveals the waiting token and copies it", async () => {
		renderSetup(OVERVIEW);

		fireEvent.click(screen.getByRole("button", { name: "Show token" }));
		expect(reveal).toHaveBeenCalledWith({});
		act((): void => {
			handlers.onSuccess?.({ data: { verificationToken: "secret_abc123" } });
		});
		expect(screen.getByText("secret_abc123")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Copy" }));
		expect(writeText).toHaveBeenCalledWith("secret_abc123");
		await waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Token copied" });
		});
	});

	it("says why the token could not be read", () => {
		renderSetup(OVERVIEW);
		const error = new Error("Gone");

		handlers.onError?.(error);

		expect(toastFailure).toHaveBeenCalledWith("Could not read the token", error);
	});
});
