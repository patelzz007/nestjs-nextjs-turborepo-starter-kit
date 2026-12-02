// @vitest-environment jsdom
// A sheet opened from its trigger, closed from a footer button when the corner close button is turned off, and a
// button group's separator, vertical unless told otherwise.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { ButtonGroup, ButtonGroupSeparator } from "../button-group";
import { Sheet, SheetClose, SheetContent, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "../sheet";

afterEach((): void => {
	cleanup();
});

describe("Sheet parts", () => {
	it("opens from the trigger and closes from a footer button, with no corner close button", (): void => {
		render(
			<Sheet>
				<SheetTrigger>Open filters</SheetTrigger>
				<SheetContent showCloseButton={false}>
					<SheetHeader>
						<SheetTitle>Filters</SheetTitle>
					</SheetHeader>
					<SheetFooter>
						<SheetClose>Done</SheetClose>
					</SheetFooter>
				</SheetContent>
			</Sheet>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Open filters" }));
		});
		const dialog = screen.getByRole("dialog", { name: "Filters" });
		expect(dialog.querySelectorAll('[data-slot="sheet-close"]').length).toBe(1);
		expect(screen.getByRole("button", { name: "Done" }).closest('[data-slot="sheet-footer"]')).not.toBeNull();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Done" }));
		});
		expect(screen.getByRole("button", { name: "Open filters" }).getAttribute("aria-expanded")).toBe("false");
	});
});

describe("ButtonGroupSeparator", () => {
	it("is vertical by default and horizontal on request", (): void => {
		render(
			<ButtonGroup>
				<ButtonGroupSeparator />
				<ButtonGroupSeparator orientation="horizontal" />
			</ButtonGroup>,
		);
		const separators = document.querySelectorAll<HTMLElement>('[data-slot="button-group-separator"]');
		expect(Array.from(separators, (separator: HTMLElement): string | null => separator.getAttribute("aria-orientation"))).toEqual(["vertical", "horizontal"]);
	});
});
