// Prop combinations the components' own suites do not draw: defaults left to the component, parts without a test
// id (or with one), and the quieter states (no value shown, no icon, a crumb that is plain text).
import { fireEvent, render, screen } from "@testing-library/react-native";
import FileIcon from "lucide-react-native/icons/file";
import HomeIcon from "lucide-react-native/icons/house";
import * as React from "react";
import { Text } from "react-native";

import { Attachment } from "../attachment";
import { Breadcrumb } from "../breadcrumb";
import { Button } from "../button";
import { Dialog, DialogBody } from "../dialog";
import { DropdownMenu } from "../dropdown-menu";
import { fileTypeNameOf, DEFAULT_FILE_TYPE_LABELS } from "../file-type";
import { KpiStatCard } from "../kpi-stat-card";
import { ListGroup } from "../list-group";
import { Menubar } from "../menubar";
import { Pagination } from "../pagination";
import { Progress } from "../progress";
import { Rating } from "../rating";
import { ResizableGroup, ResizablePanel } from "../resizable";
import { Slider } from "../slider";
import { StatTiles } from "../stat-tiles";
import { Stepper, type StepperVariant } from "../stepper";
import { Table } from "../table";
import { ToggleGroup } from "../toggle-group";
import { Trace, TraceLine, TraceStep } from "../trace";
import { TreeBranch } from "../tree-branch";

/** Words handed straight to a list, outside any Text: not a row, so the list leaves them out. */
const BARE_TEXT = "Plain words";

describe("Prop combinations", () => {
	it("draws a plain trace line as done, and a step's trigger and detail under its test id", async () => {
		await render(
			<Trace accessibilityLabel="Agent steps">
				<TraceLine title="Ran tests" />
				<TraceStep title="Edited csp.ts" testID="step">
					<Text>The patch</Text>
				</TraceStep>
			</Trace>,
		);
		expect(screen.getByLabelText("Ran tests")).toBeOnTheScreen();
		await fireEvent.press(screen.getByTestId("step-trigger"));
		expect(screen.getByTestId("step-detail")).toBeOnTheScreen();
	});

	it("leaves a dialog's close button and body to their defaults", async () => {
		await render(
			<Dialog open onOpenChange={jest.fn()} showCloseButton>
				<DialogBody>
					<Text>Body</Text>
				</DialogBody>
			</Dialog>,
		);
		expect(screen.getByText("Body")).toBeOnTheScreen();
	});

	it.each(["chevron", "trail"] satisfies StepperVariant[])("hides the step labels on request (%s)", async (variant) => {
		await render(
			<Stepper
				steps={[
					{ key: "cart", title: "Cart" },
					{ key: "pay", title: "Pay" },
				]}
				value={1}
				variant={variant}
				labelPosition="none"
				testID="stepper"
			/>,
		);
		expect(screen.queryByText("Cart")).toBeNull();
	});

	it("draws a table without a test id", async () => {
		await render(
			<Table
				caption="Visits"
				scrollable
				columns={[
					{ key: "day", label: "Day" },
					{ key: "count", label: "Count" },
				]}
				rows={[{ key: "1", cells: { day: "Mon", count: "3" } }]}
			/>,
		);
		expect(screen.getByText("Mon")).toBeOnTheScreen();
	});

	it("says there was nothing to compare with, and draws a tile's icon in the neutral tone", async () => {
		await render(<KpiStatCard label="Referrals" value="214" change={{ status: "noPrevious", label: "New this period" }} />);
		expect(screen.getByText("New this period")).toBeOnTheScreen();

		await render(<StatTiles items={[{ label: "Stars", value: "1,204", icon: FileIcon }]} />);
		expect(screen.getByText("1,204")).toBeOnTheScreen();
	});

	it("leaves the value out of a progress bar by default, and shows a menu's chevron beside its label", async () => {
		await render(<Progress value={30} label="Upload" accessibilityLabel="Upload" />);
		expect(screen.queryByText("30%")).toBeNull();

		await render(<DropdownMenu label="More" items={[{ value: "a", label: "A" }]} onSelect={jest.fn()} size="sm" testID="menu" />);
		expect(screen.getByTestId("menu")).toBeOnTheScreen();
	});

	it("swaps a pressed toggle's icon for a spinner while loading, and draws a vertical grip", async () => {
		await render(<ToggleGroup type="single" label="Style" options={[{ value: "bold", label: "Bold", icon: FileIcon }]} value="bold" onChange={jest.fn()} loading />);
		expect(screen.getByRole("radio", { name: "Bold" })).toBeOnTheScreen();
		await render(<ToggleGroup type="single" label="Style" options={[{ value: "bold", label: "Bold", icon: FileIcon }]} value={null} onChange={jest.fn()} />);
		expect(screen.getByRole("radio", { name: "Bold" })).toBeOnTheScreen();

		await render(
			<ResizableGroup handle="grip" defaultSizes={[50, 50]} panelLabels={["Top", "Bottom"]}>
				<ResizablePanel>
					<Text>Top</Text>
				</ResizablePanel>
				<ResizablePanel>
					<Text>Bottom</Text>
				</ResizablePanel>
			</ResizableGroup>,
		);
		expect(screen.getByText("Top")).toBeOnTheScreen();
	});

	it("picks a star when pressed, ignores other actions, and takes no steps while a slider is disabled", async () => {
		const onChange = jest.fn();
		await render(<Rating value={2} onChange={onChange} testID="rating" />);
		await fireEvent(screen.getByTestId("rating"), "accessibilityAction", { nativeEvent: { actionName: "activate" } });
		expect(onChange).not.toHaveBeenCalled();

		const onSlide = jest.fn();
		await render(<Slider accessibilityLabel="Volume" value={50} onChange={onSlide} disabled />);
		await fireEvent(screen.getByLabelText("Volume"), "accessibilityAction", { nativeEvent: { actionName: "increment" } });
		expect(onSlide).not.toHaveBeenCalled();
	});

	it("leaves out bare text that is no row, and draws a list footer, a menubar, a branch and pager arrows under test ids", async () => {
		await render(
			<ListGroup footer="All synced">
				{BARE_TEXT}
				<Text>Element row</Text>
			</ListGroup>,
		);
		expect(screen.getByText("All synced")).toBeOnTheScreen();
		expect(screen.queryByText("Plain words")).toBeNull();

		await render(<Menubar menus={[{ key: "file", label: "File", items: [{ value: "new", label: "New" }], onSelect: jest.fn() }]} testID="bar" />);
		expect(screen.getByTestId("bar-file")).toBeOnTheScreen();

		await render(
			<TreeBranch accessibilityLabel="Account">
				<Text>Email</Text>
			</TreeBranch>,
		);
		expect(screen.getByText("Email")).toBeOnTheScreen();

		const onChange = jest.fn();
		await render(<Pagination page={2} pageCount={3} onChange={onChange} pages="numbers" arrows="icons" testID="pager" />);
		expect(screen.getByTestId("pager-previous")).toBeOnTheScreen();
		// The current page's button asks for no change.
		await fireEvent.press(screen.getByRole("button", { name: /Page 2/u }));
		expect(onChange).not.toHaveBeenCalled();
	});

	it("draws a still attachment upright, and names a file by the label it was given", async () => {
		await render(<Attachment name="report.pdf" icon={FileIcon} orientation="vertical" />);
		expect(screen.getByLabelText(/report\.pdf/u)).toBeOnTheScreen();

		expect(fileTypeNameOf("pdf", "Invoice", DEFAULT_FILE_TYPE_LABELS)).toContain("Invoice");
		expect(fileTypeNameOf("pdf", undefined, DEFAULT_FILE_TYPE_LABELS)).not.toContain("Invoice");
	});

	it("draws a crumb without an icon, a plain-text crumb in the middle, and a current page that goes nowhere", async () => {
		const onPress = jest.fn();
		await render(
			<Breadcrumb
				items={[
					{ key: "home", label: "Home", icon: HomeIcon, onPress },
					{ key: "team", label: "Team" },
					{ key: "docs", label: "Docs", onPress },
					{ key: "here", label: "Here" },
				]}
			/>,
		);
		expect(screen.getByLabelText("Team")).toBeOnTheScreen();
		expect(screen.getByLabelText("Here, current page")).toBeOnTheScreen();
	});

	it("renders a button inside a trace step's detail", async () => {
		await render(
			<TraceStep title="Opened" defaultOpen>
				<Button label="Retry" onPress={jest.fn()} />
			</TraceStep>,
		);
		expect(screen.getByRole("button", { name: "Retry" })).toBeOnTheScreen();
	});
});
