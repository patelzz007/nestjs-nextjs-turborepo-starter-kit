// @vitest-environment jsdom
// Composed parts on paths their own suites leave out: the switcher's loading header, a profile menu link that leaves
// the app, an attachment trigger drawn as the caller's element, a context menu's portal, a grid row of suggestions,
// a questionnaire item's help text, a select trigger marked invalid by its own prop, and a failed table load with
// nothing to retry.
import { cleanup, render, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ErrorState } from "../../internal/data-table/states";
import { AppShellProfileDropdown } from "../app-shell-profile-dropdown";
import { Attachment, AttachmentTrigger } from "../attachment";
import { Autocomplete, AutocompleteContent, AutocompleteInput, AutocompleteItem, AutocompleteList, AutocompleteRow } from "../autocomplete";
import { ContextMenu, ContextMenuPortal } from "../context-menu";
import { PanelSidebarSwitcherSkeleton } from "../panel-shell-skeleton";
import { Questionnaire, QuestionnaireDescription, QuestionnaireItem, QuestionnaireTitle } from "../questionnaire";
import { Select, SelectTrigger, SelectValue } from "../select";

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

function noop(): void {
	// A handler the test does not observe.
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("composed parts", () => {
	it("draws the switcher's loading header", (): void => {
		render(<PanelSidebarSwitcherSkeleton data-testid="switcher" />);

		expect(screen.getByTestId("switcher").getAttribute("aria-hidden")).toBe("true");
	});

	it("marks a profile menu link that leaves the app", (): void => {
		render(<AppShellProfileDropdown open name="Ada Lovelace" onLogout={noop} menuItems={[{ label: "Help centre", icon: null, onClick: noop, external: true }]} />, {
			wrapper: UiKitTestProviders,
		});

		expect(screen.getByRole("button", { name: "Help centre" }).querySelector("svg.lucide-move-up-right")).not.toBeNull();
	});

	it("draws an attachment trigger as the caller's own element, keeping its type", (): void => {
		render(
			<Attachment>
				<AttachmentTrigger render={<a href="#preview">Preview</a>} />
			</Attachment>,
			{ wrapper: UiKitTestProviders },
		);

		const trigger = screen.getByRole("link", { name: "Preview" });
		expect(trigger.hasAttribute("type")).toBe(false);
	});

	it("portals an open context menu's content", (): void => {
		render(
			<ContextMenu open>
				<ContextMenuPortal>
					<p>Ported</p>
				</ContextMenuPortal>
			</ContextMenu>,
		);

		expect(screen.getByText("Ported")).toBeTruthy();
	});

	it("lays suggestions out in a grid row", (): void => {
		render(
			<Autocomplete items={["apple", "pear"]} open grid>
				<AutocompleteInput aria-label="Fruit" />
				<AutocompleteContent>
					<AutocompleteList>
						<AutocompleteRow>
							<AutocompleteItem value="apple">apple</AutocompleteItem>
							<AutocompleteItem value="pear">pear</AutocompleteItem>
						</AutocompleteRow>
					</AutocompleteList>
				</AutocompleteContent>
			</Autocomplete>,
			{ wrapper: UiKitTestProviders },
		);

		expect(document.querySelector('[data-slot="autocomplete-row"]')?.childElementCount).toBe(2);
	});

	it("gives a questionnaire item its help text", (): void => {
		render(
			<Questionnaire>
				<QuestionnaireItem name="plan">
					<QuestionnaireTitle>Which plan?</QuestionnaireTitle>
					<QuestionnaireDescription>Change it any time.</QuestionnaireDescription>
				</QuestionnaireItem>
			</Questionnaire>,
			{ wrapper: UiKitTestProviders },
		);

		expect(document.querySelector('[data-slot="questionnaire-description"]')?.textContent).toBe("Change it any time.");
	});

	it("marks a select trigger invalid from its own prop", (): void => {
		render(
			<Select<string> items={[{ value: "apple", label: "Apple" }]}>
				<SelectTrigger aria-label="Fruit" aria-invalid>
					<SelectValue placeholder="Pick one" />
				</SelectTrigger>
			</Select>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByRole("combobox", { name: "Fruit" }).getAttribute("aria-invalid")).toBe("true");
	});

	it("marks a select trigger invalid from its Select when the trigger says nothing", (): void => {
		render(
			<Select<string> items={[{ value: "apple", label: "Apple" }]} invalid>
				<SelectTrigger aria-label="Fruit">
					<SelectValue placeholder="Pick one" />
				</SelectTrigger>
			</Select>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByRole("combobox", { name: "Fruit" }).getAttribute("aria-invalid")).toBe("true");
	});

	it("reports a failed table load with no retry button when nothing can retry", (): void => {
		render(<ErrorState message="Could not load invoices" labels={UI_KIT_LABELS_EN.dataTable} />);

		expect(screen.getByRole("alert").textContent).toContain("Could not load invoices");
		expect(screen.queryByRole("button", { name: UI_KIT_LABELS_EN.dataTable.retry })).toBeNull();
	});
});
