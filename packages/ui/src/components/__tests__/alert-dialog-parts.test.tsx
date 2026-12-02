// @vitest-environment jsdom
// The alert dialog's parts on their quieter settings. Opening tells `onOpenChange` without a dismiss. A start-aligned
// header, a cancel-first mobile stack and a caller's cancel copy apply. An action with no copy of its own shows the
// default confirm text, and while loading the default loading text.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "../alert-dialog";

const LABELS = UI_KIT_LABELS_EN.alertDialog;

afterEach((): void => {
	cleanup();
});

describe("AlertDialog opening", () => {
	it("tells the caller it opened, without counting a dismiss", () => {
		const onDismiss = vi.fn<() => void>();
		const onOpenChange = vi.fn<(open: boolean) => void>();
		render(
			<AlertDialog onDismiss={onDismiss} onOpenChange={onOpenChange}>
				<AlertDialogTrigger>Delete</AlertDialogTrigger>
				<AlertDialogContent>
					<AlertDialogTitle>Delete the board?</AlertDialogTitle>
				</AlertDialogContent>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		});
		expect(onOpenChange).toHaveBeenCalledWith(true, expect.anything());
		expect(onDismiss).not.toHaveBeenCalled();
	});
});

describe("AlertDialog parts", () => {
	it("names the cancel button in the dialog's own words when the caller gives none", () => {
		render(
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Leave?</AlertDialogTitle>
					</AlertDialogHeader>
					<AlertDialogFooter confirmLabel="Leave" />
				</AlertDialogContent>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);

		const footer = screen.getByRole("button", { name: "Leave" }).closest<HTMLElement>('[data-slot="alert-dialog-footer"]');
		if (footer === null) {
			throw new Error("no footer around the confirm button");
		}
		expect(within(footer).getByRole("button", { name: UI_KIT_LABELS_EN.alertDialog.cancel })).toBeTruthy();
	});

	it("aligns a header to the start, stacks cancel first on mobile, and uses the caller's cancel copy and default confirm copy", () => {
		render(
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogHeader align="start" data-testid="header">
						<AlertDialogTitle>Leave?</AlertDialogTitle>
					</AlertDialogHeader>
					<AlertDialogFooter stackOrder="cancel-first" cancelLabel="Stay" data-testid="footer" />
				</AlertDialogContent>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByTestId("header").className).toContain("text-start");
		expect(screen.getByTestId("footer").className).toContain("flex-col sm:flex-row");
		const footer = screen.getByTestId("footer");
		expect(within(footer).getByRole("button", { name: "Stay" })).toBeTruthy();
		expect(within(footer).getByRole("button", { name: LABELS.confirm })).toBeTruthy();
	});

	it("shows the default loading copy on a loading action with none of its own", () => {
		render(
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogTitle>Saving</AlertDialogTitle>
					<AlertDialogFooter>
						<AlertDialogAction confirmLoading />
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByText(LABELS.loading)).toBeTruthy();
	});
});
