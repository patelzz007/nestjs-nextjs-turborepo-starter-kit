// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DemoAccountButton, DemoInfoBox } from "../login-form-demo";
import type { DemoAccount } from "../login-form-types";

const ADMIN: DemoAccount = { label: "Admin", email: "admin@example.test", password: "Demo-Pass-1" };
const MEMBER: DemoAccount = { label: "Member", email: "member@example.test", password: "Demo-Pass-2" };

afterEach((): void => {
	cleanup();
});

describe("DemoAccountButton", () => {
	it("picks its account, and does nothing while disabled", () => {
		const onSelect = vi.fn<(account: DemoAccount) => void>();
		const { rerender } = render(<DemoAccountButton account={ADMIN} disabled={false} onSelect={onSelect} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Admin" }));
		expect(onSelect).toHaveBeenCalledWith(ADMIN);

		rerender(<DemoAccountButton account={ADMIN} disabled onSelect={onSelect} />);
		fireEvent.click(screen.getByRole("button", { name: "Admin" }));
		expect(onSelect).toHaveBeenCalledTimes(1);
	});
});

describe("DemoInfoBox", () => {
	it("lists each account's sign-in, so it can also be typed", () => {
		render(<DemoInfoBox accounts={[ADMIN, MEMBER]} />);

		expect(screen.getByText(/admin@example\.test \/ Demo-Pass-1/u)).toBeTruthy();
		expect(screen.getByText(/member@example\.test \/ Demo-Pass-2/u)).toBeTruthy();
	});
});
