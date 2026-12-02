// @vitest-environment jsdom
// The permission check form and its verdict: a user id asked for unless the page fixes one, the shared contract
// sent once it parses, and the verdict drawn with every grant behind it (or none).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CheckPermissionInput } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { PermissionCheckForm, PermissionCheckResult } from "../permission-check-form";

const USER_ID = "0199a1b2-0000-7000-8000-000000000001";

afterEach((): void => {
	cleanup();
});

describe("PermissionCheckForm", () => {
	installJsdomUiShims();

	it("asks for a user id, and sends the check once one is given", async () => {
		const onCheck = vi.fn<(input: CheckPermissionInput) => void>();
		render(<PermissionCheckForm isPending={false} onCheck={onCheck} submitLabel="Check" idPrefix="t" />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Check" }));
		await waitFor((): void => {
			expect(screen.getByLabelText("User ID").getAttribute("aria-invalid")).toBe("true");
		});
		expect(onCheck).not.toHaveBeenCalled();

		fireEvent.change(screen.getByLabelText("User ID"), { target: { value: USER_ID } });
		fireEvent.blur(screen.getByLabelText("User ID"));
		fireEvent.click(screen.getByRole("button", { name: "Check" }));
		await waitFor((): void => {
			expect(onCheck).toHaveBeenCalledWith({ userId: USER_ID, action: "READ", resource: "USER" });
		});
	});

	it("checks the page's own user without asking for one, and holds the button while a check runs", async () => {
		const onCheck = vi.fn<(input: CheckPermissionInput) => void>();
		const { rerender } = render(<PermissionCheckForm userId={USER_ID} isPending={false} onCheck={onCheck} submitLabel="Check" idPrefix="t" />, {
			wrapper: UiKitTestProviders,
		});
		expect(screen.queryByLabelText("User ID")).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "Check" }));
		await waitFor((): void => {
			expect(onCheck).toHaveBeenCalledTimes(1);
		});

		rerender(<PermissionCheckForm userId={USER_ID} isPending onCheck={onCheck} submitLabel="Check" idPrefix="t" />);
		expect(screen.getByRole("button", { name: "Check" })).toHaveProperty("disabled", true);
	});
});

describe("PermissionCheckResult", () => {
	it("allows with every grant behind it, a detail where the grant has one", () => {
		render(
			<PermissionCheckResult
				result={{
					allowed: true,
					grants: [{ via: "role", detail: "Admin" }, { via: "direct" }],
				}}
			/>,
		);

		expect(screen.getByText("Allowed")).toBeTruthy();
		expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([expect.stringContaining(" — Admin"), expect.not.stringContaining("—")]);
	});

	it("denies with no matching grants", () => {
		render(<PermissionCheckResult result={{ allowed: false, grants: [] }} />);

		expect(screen.getByText("Denied")).toBeTruthy();
		expect(screen.getByText("No matching grants.")).toBeTruthy();
	});
});
