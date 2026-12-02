// @vitest-environment jsdom
// Starting an impersonation asks first, then signs the tab in as the other account; stopping signs it back in as
// the super-admin (read from `/auth/me`). Each failure is reported, and a cancelled confirmation starts nothing.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ApiResponseMeta, UserResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { useCallback, type JSX } from "react";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { envelopeFixture, userFixture } from "../../../../../testing/auth-fixtures";
import { useImpersonation } from "../use-impersonation";

type Impersonate = (input: { readonly userId: string }) => Promise<{ readonly data: { readonly user: UserResponse }; readonly meta: ApiResponseMeta }>;
type Login = (user: UserResponse, meta: ApiResponseMeta) => void;

interface ImpersonationMocks {
	readonly impersonate: Mock<Impersonate>;
	readonly stop: Mock<(input: object) => Promise<object>>;
	readonly me: Mock<() => Promise<{ readonly data: UserResponse; readonly meta: ApiResponseMeta }>>;
	readonly login: Mock<Login>;
	readonly toastError: Mock<(toast: { readonly title: string }) => void>;
	/** Holds the start "in flight" for a test. */
	readonly startPending: { current: boolean };
}

const mocks = vi.hoisted((): ImpersonationMocks => ({
	startPending: { current: false },
	impersonate: vi.fn<Impersonate>(),
	stop: vi.fn<(input: object) => Promise<object>>(),
	me: vi.fn<() => Promise<{ readonly data: UserResponse; readonly meta: ApiResponseMeta }>>(),
	login: vi.fn<Login>(),
	toastError: vi.fn<(toast: { readonly title: string }) => void>(),
}));

vi.mock("../../index", () => ({
	useAuth: (): object => ({
		login: mocks.login,
		api: {
			auth: {
				impersonate: { useMutation: (): object => ({ mutateAsync: mocks.impersonate, isPending: mocks.startPending.current }) },
				stopImpersonation: { useMutation: (): object => ({ mutateAsync: mocks.stop, isPending: false }) },
				me: { fetchOrThrow: mocks.me },
			},
		},
	}),
}));

vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { error: mocks.toastError, success: vi.fn(), info: vi.fn() },
}));

const TARGET = userFixture({ id: "0193f2c4-0000-7000-8000-0000000000f1", email: "member@example.test" });
const SUPER_ADMIN = userFixture({ id: "0193f2c4-0000-7000-8000-0000000000f2" });

function Harness({ onIdentityChanged }: { readonly onIdentityChanged: (() => void) | undefined }): JSX.Element {
	const controls = useImpersonation({ onIdentityChanged });
	const { requestStart } = controls;
	const handleStart = useCallback((): void => {
		requestStart({ userId: TARGET.id, label: TARGET.email });
	}, [requestStart]);
	return (
		<>
			<button type="button" onClick={handleStart}>
				Act as member
			</button>
			<button type="button" onClick={controls.stop}>
				Stop
			</button>
			{controls.confirmDialog}
		</>
	);
}

function renderHarness(onIdentityChanged?: () => void): void {
	render(
		<UiKitTestProviders>
			<Harness onIdentityChanged={onIdentityChanged} />
		</UiKitTestProviders>,
	);
}

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("useImpersonation", () => {
	it("asks before acting as another account, then signs the tab in as them", async () => {
		mocks.impersonate.mockResolvedValue(envelopeFixture({ user: TARGET }));
		const onIdentityChanged = vi.fn<() => void>();
		renderHarness(onIdentityChanged);

		fireEvent.click(screen.getByRole("button", { name: "Act as member" }));
		expect(screen.getByText(`Impersonate ${TARGET.email}?`)).toBeTruthy();
		expect(mocks.impersonate).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "Impersonate" }));

		await waitFor((): void => {
			expect(mocks.login).toHaveBeenCalledWith(TARGET, expect.anything());
		});
		expect(mocks.impersonate).toHaveBeenCalledWith({ userId: TARGET.id });
		expect(onIdentityChanged).toHaveBeenCalledTimes(1);
		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
	});

	it("keeps the confirmation open while a start is in flight", () => {
		mocks.startPending.current = true;
		renderHarness();

		fireEvent.click(screen.getByRole("button", { name: "Act as member" }));
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

		expect(screen.getByText(`Impersonate ${TARGET.email}?`)).toBeTruthy();
		mocks.startPending.current = false;
	});

	it("starts nothing when the confirmation is cancelled", () => {
		renderHarness();

		fireEvent.click(screen.getByRole("button", { name: "Act as member" }));
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

		expect(mocks.impersonate).not.toHaveBeenCalled();
	});

	it("reports a refused start", async () => {
		mocks.impersonate.mockRejectedValue(new Error("Forbidden"));
		renderHarness();

		fireEvent.click(screen.getByRole("button", { name: "Act as member" }));
		fireEvent.click(screen.getByRole("button", { name: "Impersonate" }));

		await waitFor((): void => {
			expect(mocks.toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not start impersonation" }));
		});
		expect(mocks.login).not.toHaveBeenCalled();
	});

	it("stops by signing back in as the super-admin the server restored", async () => {
		mocks.stop.mockResolvedValue({});
		mocks.me.mockResolvedValue(envelopeFixture(SUPER_ADMIN));
		const onIdentityChanged = vi.fn<() => void>();
		renderHarness(onIdentityChanged);

		fireEvent.click(screen.getByRole("button", { name: "Stop" }));

		await waitFor((): void => {
			expect(mocks.login).toHaveBeenCalledWith(SUPER_ADMIN, expect.anything());
		});
		expect(onIdentityChanged).toHaveBeenCalledTimes(1);
	});

	it("reports a failed stop", async () => {
		mocks.stop.mockRejectedValue(new Error("Session expired"));
		renderHarness();

		fireEvent.click(screen.getByRole("button", { name: "Stop" }));

		await waitFor((): void => {
			expect(mocks.toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not stop impersonation" }));
		});
	});
});
