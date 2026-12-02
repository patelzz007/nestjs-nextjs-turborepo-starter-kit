// @vitest-environment jsdom
// The small presentational parts and states no composed suite happens to draw: a card's and a table's footer, a
// command's shortcut, a popover's header, fields marked as loading, the solid file icon's flap, a footer close button
// in the dialog's own words, and a resize handle without its grip.
import { cleanup, render, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Card, CardFooter } from "../card";
import { Checkbox } from "../checkbox";
import { CommandShortcut } from "../command";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "../dialog";
import { FileType } from "../file-type";
import { Input } from "../input";
import { PopoverHeader } from "../popover";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../resizable";
import { Table, TableBody, TableCell, TableFooter, TableRow } from "../table";
import { Textarea } from "../textarea";
import { ToggleGroup, ToggleGroupItem } from "../toggle-group";

/** jsdom has no ResizeObserver; the resizable group measures its panels with one. */
class ResizeObserverStub {
	public observe(): void {
		return;
	}
	public unobserve(): void {
		return;
	}
	public disconnect(): void {
		return;
	}
}

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function slot(name: string): HTMLElement | null {
	return document.querySelector<HTMLElement>(`[data-slot="${name}"]`);
}

describe("presentational parts", () => {
	it("draws a card's footer, a table's footer, a command's shortcut and a popover's header", (): void => {
		render(
			<>
				<Card>
					<CardFooter>Saved</CardFooter>
				</Card>
				<Table>
					<TableBody>
						<TableRow>
							<TableCell>Row</TableCell>
						</TableRow>
					</TableBody>
					<TableFooter>
						<TableRow>
							<TableCell>Total</TableCell>
						</TableRow>
					</TableFooter>
				</Table>
				<CommandShortcut>⌘K</CommandShortcut>
				<PopoverHeader>Filters</PopoverHeader>
			</>,
		);

		expect(slot("card-footer")?.textContent).toBe("Saved");
		expect(slot("table-footer")?.textContent).toBe("Total");
		expect(slot("command-shortcut")?.textContent).toBe("⌘K");
		expect(slot("popover-header")?.textContent).toBe("Filters");
	});

	it("marks a checkbox, an input, a text area and a toggle group as loading", (): void => {
		render(
			<>
				<Checkbox aria-label="Agree" loading />
				<Input aria-label="Name" loading />
				<Textarea aria-label="Notes" loading />
				<ToggleGroup aria-label="Views">
					<ToggleGroupItem value="list" loading>
						List
					</ToggleGroupItem>
				</ToggleGroup>
			</>,
			{ wrapper: UiKitTestProviders },
		);

		expect(document.querySelectorAll("[data-loading]")).toHaveLength(4);
	});

	it("draws the solid file icon's folded corner", (): void => {
		const { container } = render(<FileType type="pdf" variant="solid" />, { wrapper: UiKitTestProviders });

		expect(container.querySelectorAll("svg path").length).toBeGreaterThan(1);
	});

	it("names a footer close button in the dialog's own words when the caller gives none", (): void => {
		render(
			<Dialog open>
				<DialogContent>
					<DialogTitle>Details</DialogTitle>
					<DialogFooter showCloseButton />
				</DialogContent>
			</Dialog>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getAllByRole("button", { name: UI_KIT_LABELS_EN.dialog.close }).length).toBeGreaterThan(0);
	});

	it("draws a resize handle without its grip unless asked", (): void => {
		vi.stubGlobal("ResizeObserver", ResizeObserverStub);
		render(
			<ResizablePanelGroup orientation="horizontal">
				<ResizablePanel>Left</ResizablePanel>
				<ResizableHandle />
				<ResizablePanel>Right</ResizablePanel>
			</ResizablePanelGroup>,
		);

		expect(slot("resizable-handle")?.childElementCount).toBe(0);
	});
});
