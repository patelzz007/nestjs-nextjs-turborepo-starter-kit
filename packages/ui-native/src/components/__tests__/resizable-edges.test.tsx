import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";

import { ResizableGroup, ResizablePanel } from "../resizable";

const TOP = "Top";
const BOTTOM = "Bottom";

function Stack(props: Partial<React.ComponentProps<typeof ResizableGroup>>): React.JSX.Element {
	return (
		<ResizableGroup {...props}>
			<ResizablePanel>
				<Text>{TOP}</Text>
			</ResizablePanel>
			<ResizablePanel>
				<Text>{BOTTOM}</Text>
			</ResizablePanel>
		</ResizableGroup>
	);
}

describe("ResizableGroup edges", () => {
	it("ignores a drag before the group has been measured, and keeps the gesture once it starts", async () => {
		const onSizesChange = jest.fn();
		await render(<Stack onSizesChange={onSizesChange} />);
		const handle = screen.getByLabelText("Resize panel 1 and panel 2");

		await fireEvent(handle, "responderGrant", { nativeEvent: { pageX: 10, pageY: 0 } });
		await fireEvent(handle, "responderMove", { nativeEvent: { pageX: 60, pageY: 0 } });
		await fireEvent(handle, "responderTerminationRequest");
		await fireEvent(handle, "responderTerminate");

		expect(onSizesChange).not.toHaveBeenCalled();
	});

	it("measures a vertical group by its height and follows the finger down the page", async () => {
		const onSizesChange = jest.fn();
		await render(<Stack direction="vertical" handle="grip" onSizesChange={onSizesChange} testID="stack" />);

		await fireEvent(screen.getByTestId("stack"), "layout", { nativeEvent: { layout: { width: 50, height: 200 } } });
		const handle = screen.getByTestId("stack-handle-0");
		await fireEvent(handle, "responderGrant", { nativeEvent: { pageX: 0, pageY: 100 } });
		await fireEvent(handle, "responderMove", { nativeEvent: { pageX: 0, pageY: 120 } });

		expect(onSizesChange).toHaveBeenLastCalledWith([60, 40]);
	});

	it("grows the first panel by a screen reader's increment, and falls back to numbered names past the given labels", async () => {
		const onSizesChange = jest.fn();
		await render(<Stack panelLabels={["Files"]} onSizesChange={onSizesChange} />);
		const handle = screen.getByLabelText("Resize Files and panel 2");

		await fireEvent(handle, "accessibilityAction", { nativeEvent: { actionName: "increment" } });

		expect(onSizesChange).toHaveBeenLastCalledWith([55, 45]);
	});

	it("shows the sizes it is given over its own", async () => {
		await render(<Stack sizes={[30, 70]} />);

		expect(screen.getByLabelText("Resize panel 1 and panel 2")).toHaveProp("accessibilityValue", { min: 0, max: 100, now: 30 });
	});
});
