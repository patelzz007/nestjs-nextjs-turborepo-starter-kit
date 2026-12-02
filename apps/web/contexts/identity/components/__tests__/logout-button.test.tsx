// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LogoutButton } from "@/contexts/identity/components/logout-button";

const logout = vi.hoisted(() => vi.fn<() => Promise<void>>());

vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuth: (): object => ({ logout }) }));

function renderButton(element: React.JSX.Element = <LogoutButton />): void {
	render(element, { wrapper: UiKitTestProviders });
}

beforeEach((): void => {
	logout.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("LogoutButton", () => {
	it("reads Logout by default, or the label it is given", () => {
		renderButton();
		expect(screen.getByRole("button", { name: "Logout" })).toBeTruthy();
		cleanup();

		renderButton(<LogoutButton variant="ghost">Sign out</LogoutButton>);
		expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
	});

	it("signs out once and shows progress, locked against a second press, until the page leaves", async () => {
		renderButton();

		fireEvent.click(screen.getByRole("button", { name: "Logout" }));
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});

		const button = screen.getByRole("button", { name: "Logging out..." });
		expect(button.hasAttribute("disabled")).toBe(true);
		fireEvent.click(button);
		expect(logout).toHaveBeenCalledTimes(1);
	});

	it("leaves a failed sign-out to the session layer, without an unhandled rejection", async () => {
		logout.mockRejectedValue(new Error("network"));
		renderButton();

		fireEvent.click(screen.getByRole("button", { name: "Logout" }));
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});

		expect(logout).toHaveBeenCalledTimes(1);
		expect(screen.getByRole("button", { name: "Logging out..." })).toBeTruthy();
	});
});
