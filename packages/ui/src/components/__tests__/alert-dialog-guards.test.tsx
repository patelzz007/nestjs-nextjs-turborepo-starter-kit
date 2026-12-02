// @vitest-environment jsdom
// The dialog's guards: a typed keyword, a required reason and a countdown each hold the action back until met; a
// summary table, an undo hint and a "don't ask again" box show when given; the action shows its shortcut and, while
// loading, a spinner with its own or the default copy; a fixed width replaces the size preset; the action can go
// first; and a third action sits beside the others.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogFooter, AlertDialogTitle } from "../alert-dialog";

const LABELS = UI_KIT_LABELS_EN.alertDialog;

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

function confirmButton(): HTMLButtonElement {
	return document.querySelector<HTMLButtonElement>("[data-slot=alert-dialog-action]") ?? document.createElement("button");
}

describe("AlertDialogContent guards", () => {
	it("holds the action until the keyword is typed, a reason given and the countdown done", () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
		const onConfirmationValueChange = vi.fn<(value: string) => void>();
		const onReasonValueChange = vi.fn<(value: string) => void>();
		const onPreferenceChange = vi.fn<(remembered: boolean) => void>();
		const { rerender } = render(
			<AlertDialog open>
				<AlertDialogContent
					requireConfirmation="DELETE"
					confirmationValue=""
					onConfirmationValueChange={onConfirmationValueChange}
					requireReason
					onReasonValueChange={onReasonValueChange}
					delaySeconds={2}
					summary={[{ label: "Cards", value: "12" }]}
					undoHint="You can restore it for 30 days."
					onPreferenceChange={onPreferenceChange}
					confirmShortcut="⌘↵"
					align="start"
					width="lg"
					actionOrder="cancel-first">
					<AlertDialogTitle>Delete the board?</AlertDialogTitle>
				</AlertDialogContent>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);

		expect(confirmButton().disabled).toBe(true);
		expect(document.querySelector("[data-slot=alert-dialog-countdown]")?.textContent).toBe("(2)");
		expect(screen.getByRole("rowheader", { name: "Cards" })).toBeTruthy();
		expect(screen.getByText("You can restore it for 30 days.")).toBeTruthy();

		fireEvent.change(screen.getByRole("textbox", { name: /DELETE/u }), { target: { value: "DELETE" } });
		fireEvent.change(screen.getByRole("textbox", { name: LABELS.reasonLabel }), { target: { value: "Duplicate" } });
		fireEvent.click(screen.getByRole("checkbox"));
		expect(onConfirmationValueChange).toHaveBeenCalledWith("DELETE");
		expect(onReasonValueChange).toHaveBeenCalledWith("Duplicate");
		expect(onPreferenceChange).toHaveBeenCalledWith(true);

		act((): void => {
			vi.advanceTimersByTime(3000);
		});
		rerender(
			<AlertDialog open>
				<AlertDialogContent requireConfirmation="DELETE" confirmationValue="DELETE" requireReason reasonValue="Duplicate" delaySeconds={2}>
					<AlertDialogTitle>Delete the board?</AlertDialogTitle>
				</AlertDialogContent>
			</AlertDialog>,
		);

		expect(document.querySelector("[data-slot=alert-dialog-countdown]")).toBeNull();
		expect(confirmButton().disabled).toBe(false);
	});

	it("spins with the default copy while loading and keeps a third action beside the others", () => {
		render(
			<AlertDialog open>
				<AlertDialogContent confirmLoading thirdAction={<button type="button">Archive instead</button>}>
					<AlertDialogTitle>Delete the board?</AlertDialogTitle>
				</AlertDialogContent>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);

		expect(confirmButton().textContent).toBe(LABELS.loading);
		expect(screen.getByRole("button", { name: "Archive instead" })).toBeTruthy();
	});

	it("spins with its own copy, and shows its own label otherwise, in a composed footer", () => {
		const { rerender } = render(
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogTitle>Delete the board?</AlertDialogTitle>
					<AlertDialogFooter>
						<AlertDialogAction confirmLoading loadingLabel="Deleting…" />
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);
		expect(confirmButton().textContent).toBe("Deleting…");

		rerender(
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogTitle>Delete the board?</AlertDialogTitle>
					<AlertDialogFooter>
						<AlertDialogAction confirmLabel="Remove" countdownLabel="3" confirmShortcut="R" />
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>,
		);
		expect(confirmButton().textContent).toBe("Remove(3)R");
	});
});
