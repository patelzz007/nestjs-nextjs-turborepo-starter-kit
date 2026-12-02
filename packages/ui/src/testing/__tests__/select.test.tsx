// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/select";
import { chooseOption, pressLikeAMouse } from "../select";
import { UiKitTestProviders } from "../ui-kit-test-providers";

const ITEMS = [
	{ value: "a", label: "Apple" },
	{ value: "b", label: "Banana" },
];

interface FruitSelectProps {
	readonly id: string;
	readonly onValueChange: (value: string | null) => void;
}

function FruitSelect({ id, onValueChange }: FruitSelectProps): React.JSX.Element {
	return (
		<>
			<label htmlFor={id}>Fruit</label>
			<Select items={ITEMS} value="a" onValueChange={onValueChange}>
				<SelectTrigger id={id}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{ITEMS.map((item) => (
						<SelectItem key={item.value} value={item.value}>
							{item.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</>
	);
}

afterEach((): void => {
	cleanup();
});

describe("chooseOption", () => {
	it("opens the labelled select and picks the named option", async () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(<FruitSelect id="fruit" onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });

		await chooseOption("Fruit", "Banana");

		expect(onValueChange.mock.calls.map(([value]) => value)).toEqual(["b"]);
	});

	it("takes the trigger itself when several selects share a label", async () => {
		const first = vi.fn<(value: string | null) => void>();
		const second = vi.fn<(value: string | null) => void>();
		render(
			<>
				<FruitSelect id="fruit-1" onValueChange={first} />
				<FruitSelect id="fruit-2" onValueChange={second} />
			</>,
			{ wrapper: UiKitTestProviders },
		);
		const [, secondTrigger] = screen.getAllByLabelText("Fruit");
		if (secondTrigger === undefined) {
			throw new Error("the second select is missing");
		}

		await chooseOption(secondTrigger, "Banana");

		expect(first).not.toHaveBeenCalled();
		expect(second.mock.calls.map(([value]) => value)).toEqual(["b"]);
	});
});

/** An event handler that notes each event's type in `seen`. */
function recorderOf(seen: string[]): (event: React.SyntheticEvent) => void {
	return (event: React.SyntheticEvent): void => {
		seen.push(event.type);
	};
}

describe("pressLikeAMouse", () => {
	it("sends the whole pointer sequence, ending in a click", () => {
		const seen: string[] = [];
		const record = recorderOf(seen);
		render(
			<button type="button" onPointerDown={record} onMouseDown={record} onPointerUp={record} onMouseUp={record} onClick={record}>
				Press
			</button>,
		);

		pressLikeAMouse(screen.getByRole("button", { name: "Press" }));

		expect(seen).toEqual(["pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
		fireEvent.click(screen.getByRole("button", { name: "Press" }));
		expect(seen.at(-1)).toBe("click");
	});
});
