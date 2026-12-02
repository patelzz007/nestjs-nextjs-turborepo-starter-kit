import { render, screen } from "@testing-library/react-native";
import TagIcon from "lucide-react-native/icons/tag";
import * as React from "react";
import { Text } from "react-native";

import { TimelineRailIcon, TimelineRailItem } from "../timeline-rail";

describe("TimelineRailItem layouts", () => {
	it("lays a horizontal entry out with its label above the node and a line on to the next", async () => {
		await render(
			<TimelineRailItem orientation="horizontal" node={<TimelineRailIcon icon={TagIcon} />} above={<Text>Step 1</Text>} testID="step">
				<Text>Ordered</Text>
			</TimelineRailItem>,
		);

		expect(screen.getByText("Step 1")).toBeOnTheScreen();
		expect(screen.getByTestId("step-content")).toHaveTextContent("Ordered");
		expect(screen.getByTestId("step-connector", { includeHiddenElements: true })).toBeTruthy();
	});

	it("draws every layout without test ids, the last horizontal entry with no label above", async () => {
		await render(
			<>
				<TimelineRailItem orientation="horizontal" isLast node={<TimelineRailIcon icon={TagIcon} />}>
					<Text>Shipped</Text>
				</TimelineRailItem>
				<TimelineRailItem align="center" node={<TimelineRailIcon icon={TagIcon} />}>
					<Text>Centred</Text>
				</TimelineRailItem>
				<TimelineRailItem node={<TimelineRailIcon icon={TagIcon} />}>
					<Text>Middle</Text>
				</TimelineRailItem>
			</>,
		);

		expect(screen.getByText("Shipped")).toBeOnTheScreen();
		expect(screen.getByText("Centred")).toBeOnTheScreen();
		expect(screen.getByText("Middle")).toBeOnTheScreen();
	});
});
