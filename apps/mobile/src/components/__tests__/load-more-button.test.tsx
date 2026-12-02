import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";

import { LoadMoreButton } from "../load-more-button";

describe("LoadMoreButton", () => {
	it("hands back the cursor of the next page, a keyset cursor or a page number", async () => {
		const onCursor = jest.fn<undefined, [string]>();
		const onPage = jest.fn<undefined, [number]>();
		await render(
			<>
				<LoadMoreButton label="Load more" cursor="cursor-2" onLoadMore={onCursor} testID="by-cursor" />
				<LoadMoreButton label="Load more files" cursor={2} onLoadMore={onPage} size="sm" accessibilityHint="Shows the next files" />
			</>,
		);

		await fireEvent.press(screen.getByTestId("by-cursor"));
		await fireEvent.press(screen.getByRole("button", { name: "Load more files" }));

		expect(onCursor).toHaveBeenCalledWith("cursor-2");
		expect(onPage).toHaveBeenCalledWith(2);
		expect(screen.getByRole("button", { name: "Load more files" })).toHaveProp("accessibilityHint", "Shows the next files");
	});
});
