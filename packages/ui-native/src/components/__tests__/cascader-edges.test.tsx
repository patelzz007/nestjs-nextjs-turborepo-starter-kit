// The cascader's less-travelled paths: a single-item count, a branch marked as having children with no loader, a
// level still loading, folding a branch back in tree mode, searching in tree mode, and the field's other displays.
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import * as React from "react";

import type { CascaderNode } from "../../lib/cascader";
import { Cascader, CascaderPanel } from "../cascader";

const TREE: readonly CascaderNode[] = [
	{
		value: "europe",
		label: "Europe",
		count: 1,
		children: [{ value: "de", label: "Germany", children: [{ value: "ber", label: "Berlin" }] }],
	},
	{ value: "asia", label: "Asia", hasChildren: true },
];

function notSelectable(): boolean {
	return false;
}

function never(): Promise<readonly CascaderNode[]> {
	return new Promise((): void => undefined);
}

describe("Cascader edges", () => {
	beforeEach(() => {
		jest.spyOn(Haptics, "selectionAsync").mockResolvedValue(undefined);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it("counts a single item, and opens a branch marked as having children even with no loader", async () => {
		await render(<CascaderPanel items={TREE} value={null} onChange={jest.fn()} />);
		expect(screen.getByLabelText("1 item")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: "Asia" }));

		expect(screen.getByRole("header", { name: "All / Asia" })).toBeOnTheScreen();
	});

	it("does nothing when a leaf the caller cannot pick is pressed", async () => {
		const onChange = jest.fn();
		await render(<CascaderPanel items={[{ value: "x", label: "Locked" }]} selectable={notSelectable} value={null} onChange={onChange} />);

		await fireEvent.press(screen.getByText("Locked"));

		expect(onChange).not.toHaveBeenCalled();
	});

	it("shows a level that is still loading", async () => {
		await render(<CascaderPanel items={TREE} value={null} onChange={jest.fn()} getChildren={never} />);

		await fireEvent.press(screen.getByRole("button", { name: "Asia" }));

		expect(screen.getByLabelText("Loading…")).toBeOnTheScreen();
	});

	it("folds an open branch back in tree mode, and searches the whole tree there", async () => {
		await render(<CascaderPanel items={TREE} mode="tree" value={null} onChange={jest.fn()} />);
		await fireEvent.press(screen.getByRole("button", { name: "Expand Europe" }));
		expect(screen.getByText("Germany")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Collapse Europe" }));
		expect(screen.queryByText("Germany")).toBeNull();

		await fireEvent.changeText(screen.getByLabelText("Search"), "europe");
		expect(screen.getByRole("button", { name: "Europe" })).not.toHaveProp("accessibilityHint", expect.anything());
		await fireEvent.changeText(screen.getByLabelText("Search"), "berlin");
		expect(screen.getByRole("radio", { name: "Berlin" })).toHaveProp("accessibilityHint", "Europe / Germany");
	});

	it("writes the picked leaf, writes several picks as a count even in path display, and closes on Done", async () => {
		await render(<Cascader label="City" items={TREE} value="ber" onChange={jest.fn()} display="leaf" />);
		expect(screen.getByRole("combobox", { name: "City, Berlin" })).toBeOnTheScreen();

		await render(<Cascader label="Cities" items={TREE} multiple value={["ber", "de"]} onChange={jest.fn()} display="path" testID="cities" />);
		expect(screen.getByRole("combobox", { name: "Cities, 2 selected" })).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("combobox"));
		expect(screen.getByTestId("cities-sheet")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Done" }));
		expect(screen.queryByTestId("cities-sheet")).toBeNull();
	});
});
