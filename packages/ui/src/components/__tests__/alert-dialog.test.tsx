// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from "../alert-dialog";
import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";

function buttonNames(): string[] {
	return within(screen.getByRole("alertdialog"))
		.getAllByRole("button")
		.map((button) => button.textContent);
}

afterEach((): void => {
	cleanup();
});

describe("AlertDialogContent's built-in footer", () => {
	it("asks with Cancel and the action, in the dialog's own words", () => {
		const onConfirm = vi.fn<() => void>();
		const onCancel = vi.fn<() => void>();
		render(
			<AlertDialog open>
				<AlertDialogContent labels={{ confirm: "Delete", cancel: "Keep it" }} onConfirm={onConfirm} onCancel={onCancel}>
					<AlertDialogTitle>Delete the board?</AlertDialogTitle>
					<AlertDialogDescription>Its cards go with it.</AlertDialogDescription>
				</AlertDialogContent>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);

		expect(buttonNames()).toEqual(["Keep it", "Delete"]);
		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		expect(onConfirm).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
		expect(onCancel).toHaveBeenCalledTimes(1);
	});
});

describe("AlertDialogFooter composed with its own buttons", () => {
	// Regression: a composed footer drew the default Cancel and Confirm (its own buttons dropped), and the content
	// drew its built-in footer as well — four buttons, none of them the dialog's.
	it("shows exactly its own buttons, once", () => {
		const onContinue = vi.fn<() => void>();
		render(
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
					<AlertDialogFooter>
						<AlertDialogCancel>Not now</AlertDialogCancel>
						<AlertDialogAction onClick={onContinue}>Continue</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);

		expect(buttonNames()).toEqual(["Not now", "Continue"]);
		fireEvent.click(screen.getByRole("button", { name: "Continue" }));
		expect(onContinue).toHaveBeenCalledTimes(1);
	});

	it("brings the built-in footer back when the composed one goes", () => {
		function Toggle(): React.JSX.Element {
			const [composed, setComposed] = React.useState(true);
			const dropFooter = React.useCallback((): void => {
				setComposed(false);
			}, []);
			return (
				<AlertDialog open>
					<AlertDialogContent labels={{ confirm: "OK" }}>
						<AlertDialogTitle>Switch</AlertDialogTitle>
						{composed ? (
							<AlertDialogFooter>
								<button type="button" onClick={dropFooter}>
									Use the built-in buttons
								</button>
							</AlertDialogFooter>
						) : null}
					</AlertDialogContent>
				</AlertDialog>
			);
		}
		render(<Toggle />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Use the built-in buttons" }));

		expect(buttonNames()).toEqual(["Cancel", "OK"]);
	});

	it("draws the default buttons, or its own, when used outside a dialog's content", () => {
		render(
			<AlertDialog open>
				<AlertDialogFooter confirmLabel="Save" cancelLabel="Back" />
				<AlertDialogFooter>
					<span>Own button</span>
				</AlertDialogFooter>
			</AlertDialog>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByText("Own button")).toBeTruthy();

		expect(screen.getByText("Save")).toBeTruthy();
		expect(screen.getByText("Back")).toBeTruthy();
	});
});
