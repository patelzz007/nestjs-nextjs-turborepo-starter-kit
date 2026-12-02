// @vitest-environment jsdom
// The admin's delete confirmation: a request opens it named after what goes, Cancel closes it and settles the
// request, a confirmed delete closes it once done, and a delete that fails keeps it open to try again.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { useResourceDeleteDialog, type ResourceDeleteRequest } from "../resource-delete-dialog";

interface HarnessProps {
	readonly request: ResourceDeleteRequest;
	readonly onSettled: () => void;
}

function Harness({ request, onSettled }: HarnessProps): React.JSX.Element {
	const { requestDelete, resourceDeleteDialog } = useResourceDeleteDialog();
	const ask = React.useCallback((): void => {
		void requestDelete(request).then(onSettled);
	}, [onSettled, request, requestDelete]);
	return (
		<>
			<button type="button" onClick={ask}>
				Delete it
			</button>
			{resourceDeleteDialog}
		</>
	);
}

afterEach((): void => {
	cleanup();
});

function open(): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: "Delete it" }));
	});
}

describe("useResourceDeleteDialog", () => {
	installJsdomUiShims();

	it("asks before deleting, and settles the request when cancelled", async () => {
		const onConfirm = vi.fn<() => void>();
		const onSettled = vi.fn<() => void>();
		render(<Harness request={{ title: "Delete 2 products?", description: "They leave the catalog.", count: 2, onConfirm }} onSettled={onSettled} />, {
			wrapper: UiKitTestProviders,
		});
		open();
		expect(screen.getByRole("alertdialog").textContent).toContain("Delete 2 products?");

		fireEvent.click(screen.getByRole("button", { name: /cancel/iu }));

		await waitFor((): void => {
			expect(onSettled).toHaveBeenCalledTimes(1);
		});
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it("deletes on confirm and closes once done; a failed delete stays open", async () => {
		const onSettled = vi.fn<() => void>();
		const onConfirm = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error("refused")).mockResolvedValueOnce(undefined);
		render(<Harness request={{ title: "Delete the product?", description: "It leaves the catalog.", onConfirm }} onSettled={onSettled} />, {
			wrapper: UiKitTestProviders,
		});
		open();
		const confirm = (): HTMLElement => {
			const buttons = screen.getAllByRole("button", { name: /delete/iu }).filter((button) => button.closest("[role='alertdialog']") !== null);
			const button = buttons.at(-1);
			if (button === undefined) {
				throw new Error("no confirm button");
			}
			return button;
		};

		await act(async (): Promise<void> => {
			fireEvent.click(confirm());
			await Promise.resolve();
		});
		expect(screen.getByRole("alertdialog")).toBeTruthy();
		expect(onSettled).not.toHaveBeenCalled();

		await act(async (): Promise<void> => {
			fireEvent.click(confirm());
			await Promise.resolve();
		});
		await waitFor((): void => {
			expect(onSettled).toHaveBeenCalledTimes(1);
		});
		expect(onConfirm).toHaveBeenCalledTimes(2);
	});

	it("stays open when dismissed while the delete is still running", async () => {
		const onSettled = vi.fn<() => void>();
		const onConfirm = vi.fn<() => Promise<void>>((): Promise<void> => new Promise<void>((): void => undefined));
		render(<Harness request={{ title: "Delete the product?", description: "It leaves the catalog.", onConfirm }} onSettled={onSettled} />, {
			wrapper: UiKitTestProviders,
		});
		open();
		const dialog = screen.getByRole("alertdialog");
		const confirm = Array.from(dialog.querySelectorAll("button")).find((button) => /delete/iu.test(button.textContent));
		if (confirm === undefined) {
			throw new Error("no confirm button");
		}

		await act(async (): Promise<void> => {
			fireEvent.click(confirm);
			await Promise.resolve();
		});
		act((): void => {
			fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
		});

		expect(screen.getByRole("alertdialog")).toBeTruthy();
		expect(onSettled).not.toHaveBeenCalled();
	});
});
