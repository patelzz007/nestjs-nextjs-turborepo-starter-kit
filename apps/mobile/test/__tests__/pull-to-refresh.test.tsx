import { render } from "@testing-library/react-native";
import * as React from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { pullToRefresh } from "../pull-to-refresh";

describe("pullToRefresh", () => {
	it("pulls the screen's own scroll view down", async () => {
		const onRefresh = jest.fn();
		await render(
			<View testID="screen">
				<ScrollView refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} />} />
			</View>,
		);

		await pullToRefresh("screen");

		expect(onRefresh).toHaveBeenCalledTimes(1);
	});

	it("refuses a screen with no refresh control, or with more than one", async () => {
		const view = await render(<View testID="screen" />);
		await expect(pullToRefresh("screen")).rejects.toThrow('Expected one refresh control in "screen", found 0.');

		await view.rerender(
			<View testID="screen">
				<ScrollView refreshControl={<RefreshControl refreshing={false} onRefresh={jest.fn()} />} />
				<ScrollView refreshControl={<RefreshControl refreshing={false} onRefresh={jest.fn()} />} />
			</View>,
		);
		await expect(pullToRefresh("screen")).rejects.toThrow('Expected one refresh control in "screen", found 2.');
	});
});
