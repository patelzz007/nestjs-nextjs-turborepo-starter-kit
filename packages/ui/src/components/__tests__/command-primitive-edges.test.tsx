// @vitest-environment jsdom
// The command primitive's quieter paths. The server render draws every part as visible with nothing highlighted.
// With nothing highlighted, ArrowUp starts from the last option and Enter is left alone. A disabled option ignores
// its click and the pointer; a pointer over the highlighted option keeps it; a click the caller cancelled selects
// nothing; with pointer selection off, hovering never moves the highlight.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import * as CommandPrimitive from "../command-primitive";

beforeAll((): void => {
	Element.prototype.scrollIntoView = (): void => undefined;
});

afterEach((): void => {
	cleanup();
});

function cancel(event: React.MouseEvent<HTMLDivElement>): void {
	event.preventDefault();
}

interface ListProps {
	readonly onSelect?: (value: string) => void;
	readonly disablePointerSelection?: boolean;
	readonly value?: string;
	readonly onValueChange?: (value: string) => void;
}

function List({ onSelect, disablePointerSelection = false, value, onValueChange }: ListProps): React.JSX.Element {
	return (
		<CommandPrimitive.Root label="Pages" disablePointerSelection={disablePointerSelection} value={value} onValueChange={onValueChange}>
			<CommandPrimitive.Input placeholder="Search" />
			<CommandPrimitive.List>
				<CommandPrimitive.Group heading="Pages">
					<CommandPrimitive.Item value="home" onSelect={onSelect}>
						Home
					</CommandPrimitive.Item>
					<CommandPrimitive.Item value="cancelled" onSelect={onSelect} onClick={cancel}>
						Cancelled
					</CommandPrimitive.Item>
					<CommandPrimitive.Item value="locked" disabled onSelect={onSelect}>
						Locked
					</CommandPrimitive.Item>
					<CommandPrimitive.Item value="last" onSelect={onSelect}>
						Last
					</CommandPrimitive.Item>
				</CommandPrimitive.Group>
				<CommandPrimitive.Separator />
			</CommandPrimitive.List>
		</CommandPrimitive.Root>
	);
}

function option(name: string): HTMLElement {
	return screen.getByRole("option", { name });
}

function input(): HTMLElement {
	return screen.getByRole("combobox", { name: "Pages" });
}

describe("CommandPrimitive edges", () => {
	it("renders every part visible with nothing highlighted on the server", (): void => {
		const html = renderToString(<List />);
		expect(html).toContain("Home");
		expect(html).toContain('role="separator"');
		expect(html).not.toContain('aria-selected="true"');
	});

	it("leaves Enter alone with no listed highlight, starts the arrows from either end, and ignores hover with pointer selection off", (): void => {
		const onSelect = vi.fn<(value: string) => void>();
		const onValueChange = vi.fn<(value: string) => void>();
		// Controlled to a value no option has, so nothing is highlighted.
		render(<List onSelect={onSelect} value="gone" onValueChange={onValueChange} disablePointerSelection />);
		onValueChange.mockClear();
		fireEvent.pointerMove(option("Home"));
		expect(onValueChange).not.toHaveBeenCalled();
		expect(fireEvent.keyDown(input(), { key: "Enter" })).toBe(true);
		expect(onSelect).not.toHaveBeenCalled();
		fireEvent.keyDown(input(), { key: "ArrowUp" });
		expect(onValueChange).toHaveBeenLastCalledWith("last");
		fireEvent.keyDown(input(), { key: "ArrowDown" });
		expect(onValueChange).toHaveBeenLastCalledWith("home");
	});

	it("ignores a disabled option and a cancelled click, and keeps a hovered highlight", (): void => {
		const onSelect = vi.fn<(value: string) => void>();
		render(<List onSelect={onSelect} />);
		fireEvent.click(option("Locked"));
		fireEvent.pointerMove(option("Locked"));
		expect(option("Locked").getAttribute("aria-selected")).toBe("false");
		fireEvent.click(option("Cancelled"));
		expect(onSelect).not.toHaveBeenCalled();

		fireEvent.pointerMove(option("Home"));
		fireEvent.pointerMove(option("Home"));
		expect(option("Home").getAttribute("aria-selected")).toBe("true");
	});
});
