// The last prop combinations the components' own suites leave out: pickers without test ids, a one-day range, a
// sidebar opened on a nested page, a tree leaf and a disabled node, an empty time value, a primary menu, an empty
// segmented control, a toast that cannot be dismissed, a field's label row parts, a star pressed, a busy slider.
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import * as React from "react";
import { Text } from "react-native";

import { DateRangePicker } from "../date-range-picker";
import { DropdownMenu } from "../dropdown-menu";
import { Field, FieldSet } from "../field";
import { Input } from "../input";
import { MultiDateField } from "../multi-date-field";
import { Rating } from "../rating";
import { SegmentedControl } from "../segmented-control";
import { Sidebar } from "../sidebar";
import { Slider } from "../slider";
import { TimePicker } from "../time-picker";
import { Toast } from "../toast";
import { Tree } from "../tree";

const TODAY = "2026-10-12";

function noProblem(): null {
	return null;
}

beforeEach(() => {
	jest.spyOn(Haptics, "selectionAsync").mockResolvedValue(undefined);
});

afterEach(() => {
	jest.restoreAllMocks();
});

describe("Late edges", () => {
	it("counts a one-day range, and draws pickers without test ids", async () => {
		await render(
			<DateRangePicker
				visible
				title="Choose dates"
				initialRange={{ from: "2026-10-01", to: "2026-10-01" }}
				minDate="2026-09-10"
				maxDate={TODAY}
				today={TODAY}
				locale="en-MY"
				validate={noProblem}
				onApply={jest.fn()}
				onClose={jest.fn()}
			/>,
		);
		expect(screen.getByText(/1 day/u)).toBeOnTheScreen();

		await render(
			<MultiDateField
				label="Delivery days"
				value={[]}
				onChange={jest.fn()}
				placeholder="Pick the days"
				minDate="2026-01-01"
				maxDate="2027-12-31"
				today={TODAY}
				locale="en-MY"
			/>,
		);
		await fireEvent.press(screen.getByRole("button", { name: /Delivery days/u }));
		expect(screen.getByRole("button", { name: "Apply" })).toBeOnTheScreen();
	});

	it("opens on the branch that holds the active page, and folds it on a press", async () => {
		await render(
			<Sidebar
				groups={[{ key: "g", items: [{ key: "projects", label: "Projects", items: [{ key: "alpha", label: "Alpha", active: true, onPress: jest.fn() }] }] }]}
				searchPlaceholder="Search"
			/>,
		);
		expect(screen.getByText("Alpha")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: /Projects/u }));
		expect(screen.queryByText("Alpha")).toBeNull();
	});

	it("selects a leaf without folding anything, and greys out a disabled node", async () => {
		const onSelect = jest.fn();
		await render(
			<Tree
				items={[
					{ value: "readme", label: "README.md" },
					{ value: "locked", label: "locked.md", disabled: true },
				]}
				onSelect={onSelect}
			/>,
		);
		await fireEvent.press(screen.getByRole("button", { name: /README/u }));
		expect(onSelect).toHaveBeenCalledWith("readme");
		expect(screen.getByRole("button", { name: /locked/u })).toBeDisabled();
	});

	it("shows no time while none is picked, and a primary menu's chevron in its own colour", async () => {
		await render(<TimePicker label="Start" value={null} onChange={jest.fn()} placeholder="Pick a time" />);
		expect(screen.getByText("Pick a time")).toBeOnTheScreen();

		await render(<DropdownMenu label="More" items={[{ value: "a", label: "A" }]} onSelect={jest.fn()} variant="primary" testID="menu" />);
		expect(screen.getByTestId("menu")).toBeOnTheScreen();
	});

	it("draws an empty segmented control, and slides the thumb once the track is measured", async () => {
		await render(<SegmentedControl label="Nothing" options={[]} value="" onChange={jest.fn()} />);
		expect(screen.getByLabelText("Nothing")).toBeOnTheScreen();

		const view = await render(
			<SegmentedControl
				label="Range"
				options={[
					{ value: "day", label: "Day" },
					{ value: "week", label: "Week" },
				]}
				value="day"
				onChange={jest.fn()}
				testID="range"
			/>,
		);
		await fireEvent(screen.getByTestId("range"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 40 } } });
		await view.rerender(
			<SegmentedControl
				label="Range"
				options={[
					{ value: "day", label: "Day" },
					{ value: "week", label: "Week" },
				]}
				value="week"
				onChange={jest.fn()}
				testID="range"
			/>,
		);
		expect(screen.getByRole("radio", { name: "Week" })).toBeChecked();
	});

	it("leaves room instead of a close button on a toast that cannot be dismissed", async () => {
		await render(
			<Toast
				tone="info"
				message="Synced."
				durationMs={null}
				offscreenOffset={100}
				leaving={false}
				closeButton={false}
				onDismiss={jest.fn()}
				onLeft={jest.fn()}
				testID="toast"
			/>,
		);
		expect(screen.queryByTestId("toast-close")).toBeNull();
	});

	it("draws a label row with only trailing content, or none, and a field set without a description", async () => {
		await render(
			<Field labelTrailing={<Text>Optional</Text>}>
				<Input value="" onChange={jest.fn()} accessibilityLabel="Code" />
			</Field>,
		);
		expect(screen.getByText("Optional")).toBeOnTheScreen();

		await render(
			<Field>
				<Input value="" onChange={jest.fn()} accessibilityLabel="Bare" />
			</Field>,
		);
		expect(screen.getByLabelText("Bare")).toBeOnTheScreen();

		await render(
			<FieldSet legend="Contact">
				<Input value="" onChange={jest.fn()} accessibilityLabel="Phone" />
			</FieldSet>,
		);
		expect(screen.getByText("Contact")).toBeOnTheScreen();
	});

	it("picks the star pressed, and takes no steps while a slider is busy", async () => {
		const onChange = jest.fn();
		await render(<Rating value={0} onChange={onChange} testID="rating" />);
		await fireEvent.press(screen.getByLabelText("3 stars", { includeHiddenElements: true }));
		expect(onChange).toHaveBeenCalledWith(3);

		const onSlide = jest.fn();
		await render(<Slider accessibilityLabel="Volume" value={50} onChange={onSlide} loading />);
		// A busy slider offers a screen reader no steps at all.
		expect(screen.getByLabelText("Volume")).toHaveProp("accessibilityActions", []);
	});
});
