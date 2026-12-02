// @vitest-environment jsdom
// The sidebar's keyboard toggle (Ctrl/Cmd + its key), a mobile sheet left open when the viewport is wide, and
// useSidebar outside a provider.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { SidebarProvider, useSidebar } from "../sidebar-context";

beforeEach((): void => {
	// A wide (desktop) viewport: the mobile query does not match.
	vi.stubGlobal("matchMedia", (query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
		matches: false,
		media: query,
		addEventListener: (): void => undefined,
		removeEventListener: (): void => undefined,
	}));
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function State(): React.JSX.Element {
	const { state } = useSidebar();
	return <p>{state}</p>;
}

describe("SidebarProvider keyboard shortcut", () => {
	it("toggles with Ctrl or Cmd and its key, and ignores the key alone", (): void => {
		render(
			<SidebarProvider keyboardShortcut="k">
				<State />
			</SidebarProvider>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByText("expanded")).toBeTruthy();
		act((): void => {
			fireEvent.keyDown(window, { key: "k", ctrlKey: true });
		});
		expect(screen.getByText("collapsed")).toBeTruthy();
		act((): void => {
			fireEvent.keyDown(window, { key: "k", metaKey: true });
		});
		expect(screen.getByText("expanded")).toBeTruthy();
		act((): void => {
			fireEvent.keyDown(window, { key: "k" });
			fireEvent.keyDown(window, { key: "j", ctrlKey: true });
		});
		expect(screen.getByText("expanded")).toBeTruthy();
	});

	it("closes a mobile sheet that is open on a wide viewport", (): void => {
		const onOpenMobileChange = vi.fn<(open: boolean) => void>();
		render(
			<SidebarProvider openMobile onOpenMobileChange={onOpenMobileChange}>
				<State />
			</SidebarProvider>,
			{ wrapper: UiKitTestProviders },
		);
		expect(onOpenMobileChange).toHaveBeenCalledWith(false);
	});

	it("refuses useSidebar outside a provider", (): void => {
		vi.spyOn(console, "error").mockImplementation((): void => undefined);
		expect((): void => {
			render(<State />);
		}).toThrow("useSidebar must be used within a SidebarProvider.");
	});
});
