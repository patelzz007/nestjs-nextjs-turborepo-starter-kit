// @vitest-environment jsdom
// The combobox showcase's simulated remote search: no "nothing matches" row while the search runs, one once it
// comes back empty, and the picked language named under the field.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ComboboxShowcase } from "@/components/dashboard/showcase/combobox-showcase";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** How long the showcase's simulated server takes to answer. */
const REMOTE_DELAY_MS = 400;

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

function remoteField(): HTMLElement {
	return screen.getByPlaceholderText("Search languages…");
}

function search(text: string): void {
	act((): void => {
		remoteField().focus();
		fireEvent.click(remoteField());
		fireEvent.keyDown(remoteField(), { key: "ArrowDown" });
	});
	act((): void => {
		fireEvent.change(remoteField(), { target: { value: text } });
	});
}

function answer(): void {
	act((): void => {
		vi.advanceTimersByTime(REMOTE_DELAY_MS);
	});
}

describe("ComboboxShowcase remote search", (): void => {
	installJsdomUiShims();

	it("says nothing matches only once the search has come back empty", (): void => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		render(<ComboboxShowcase />, { wrapper: UiKitTestProviders });

		search("zzz");
		// Base UI appends an invisible word joiner so a repeated message is announced again; match the words.
		expect(screen.queryByText(/^Nothing matches "zzz"/u)).toBeNull();
		answer();

		expect(screen.getByText(/^Nothing matches "zzz"/u)).toBeTruthy();
	});

	it("names the language picked from the search results", (): void => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		render(<ComboboxShowcase />, { wrapper: UiKitTestProviders });

		search("rus");
		answer();
		const rust = screen.getByRole("option", { name: "Rust" });
		act((): void => {
			fireEvent.pointerDown(rust, { pointerType: "mouse" });
			fireEvent.click(rust);
		});

		expect(screen.getByText("rs")).toBeTruthy();
		expect(screen.getAllByText("Rust").length).toBeGreaterThan(0);
	});
});
