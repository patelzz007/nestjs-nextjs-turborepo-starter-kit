// @vitest-environment jsdom
// The breadcrumb showcase's own wiring: a demo crumb never leaves the page, the state buttons switch the demo trail
// (an error offers a retry back to ready), and copying the link says whether it worked.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toastMessage } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { BreadcrumbShowcase } from "../breadcrumb-showcase";

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

function stateRow(): HTMLElement {
	const row = screen.getByText(/^State — /u).parentElement;
	if (row === null) {
		throw new Error("no state row");
	}
	return row;
}

describe("BreadcrumbShowcase", () => {
	installJsdomUiShims();

	it("keeps a demo crumb from leaving the page", () => {
		render(<BreadcrumbShowcase />, { wrapper: UiKitTestProviders });
		const [home] = screen.getAllByRole("link", { name: /Home/u });
		expect(fireEvent.click(home ?? document.body)).toBe(false);
	});

	it("switches the demo trail's state, and retries an error back to ready", () => {
		render(<BreadcrumbShowcase />, { wrapper: UiKitTestProviders });
		fireEvent.click(within(stateRow()).getByRole("button", { name: "Error" }));
		expect(screen.getByText("State — error")).toBeTruthy();
		expect(within(stateRow()).getByRole("button", { name: "Error" }).getAttribute("aria-pressed")).toBe("true");

		fireEvent.click(within(stateRow()).getByRole("button", { name: /retry/iu }));
		expect(screen.getByText("State — ready")).toBeTruthy();

		fireEvent.click(within(stateRow()).getByRole("button", { name: "Loading" }));
		expect(screen.getByText("State — loading")).toBeTruthy();
	});

	it("says when copying the link worked and when it did not", async () => {
		const copied = vi.spyOn(toastMessage, "success");
		const failed = vi.spyOn(toastMessage, "error");
		render(<BreadcrumbShowcase />, { wrapper: UiKitTestProviders });
		const [copy] = screen.getAllByRole("button", { name: /copy/iu });

		await act(async (): Promise<void> => {
			fireEvent.click(copy ?? document.body);
			await Promise.resolve();
		});
		expect(copied).toHaveBeenCalledWith(expect.objectContaining({ title: "Link copied" }));

		vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
		await act(async (): Promise<void> => {
			fireEvent.click(copy ?? document.body);
			await Promise.resolve();
		});
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not copy link" }));
	});
});
