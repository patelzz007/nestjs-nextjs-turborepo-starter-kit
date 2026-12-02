// @vitest-environment jsdom
// A sidebar section's header. Its arrow buttons move the section up and down (each off at its end of the list), and
// Alt+↑ / Alt+↓ on a focused button do the same; a plain arrow is not a move. While searching the controls hide.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PanelSidebarSectionHeader, type PanelSidebarSectionHeaderProps } from "../panel-sidebar-section-header";

type Move = (key: string, allKeys: readonly string[]) => void;

afterEach((): void => {
	cleanup();
});

const KEYS: readonly string[] = ["sales", "reports", "settings"];

function renderHeader(overrides: Partial<PanelSidebarSectionHeaderProps> = {}): {
	readonly up: ReturnType<typeof vi.fn<Move>>;
	readonly down: ReturnType<typeof vi.fn<Move>>;
} {
	const up = vi.fn<Move>();
	const down = vi.fn<Move>();
	render(
		<PanelSidebarSectionHeader
			title="Reports"
			sectionKey="reports"
			titleId="reports-title"
			index={1}
			isLast={false}
			isSearching={false}
			isActiveSection
			allKeys={KEYS}
			color="teal"
			moveUpTitle="Move up"
			moveDownTitle="Move down"
			moveUpAriaLabel="Move Reports up"
			moveDownAriaLabel="Move Reports down"
			onMoveSectionUp={up}
			onMoveSectionDown={down}
			{...overrides}
		/>,
	);
	return { up, down };
}

describe("PanelSidebarSectionHeader", () => {
	it("moves by its buttons and by Alt+arrows, and ignores a plain arrow", (): void => {
		const { up, down } = renderHeader();
		fireEvent.click(screen.getByRole("button", { name: "Move Reports up" }));
		fireEvent.click(screen.getByRole("button", { name: "Move Reports down" }));
		expect(up).toHaveBeenCalledWith("reports", KEYS);
		expect(down).toHaveBeenCalledWith("reports", KEYS);

		const upButton = screen.getByRole("button", { name: "Move Reports up" });
		fireEvent.keyDown(upButton, { key: "ArrowUp" });
		expect(up).toHaveBeenCalledTimes(1);
		fireEvent.keyDown(upButton, { key: "ArrowUp", altKey: true });
		fireEvent.keyDown(upButton, { key: "ArrowDown", altKey: true });
		fireEvent.keyDown(upButton, { key: "Home", altKey: true });
		expect(up).toHaveBeenCalledTimes(2);
		expect(down).toHaveBeenCalledTimes(2);
	});

	it("turns off the move past either end, and hides its controls while searching", (): void => {
		renderHeader({ index: 0, isLast: true, isActiveSection: false, color: undefined });
		expect(screen.getByRole("button", { name: "Move Reports up" })).toHaveProperty("disabled", true);
		expect(screen.getByRole("button", { name: "Move Reports down" })).toHaveProperty("disabled", true);
		cleanup();

		renderHeader({ isSearching: true });
		expect(screen.queryByRole("button")).toBeNull();
	});
});
