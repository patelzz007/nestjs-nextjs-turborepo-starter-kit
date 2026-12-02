import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";

import { Pagination, paginationRange } from "../pagination";

describe("paginationRange gaps", () => {
	it("shows the one page a gap of one would hide, and ends without an ellipsis when the last page is in reach", () => {
		const options = { siblingCount: 1, boundaryCount: 1, showLastPage: true };
		expect(paginationRange(4, 9, options)).toStrictEqual([1, 2, 3, 4, 5, "ellipsis", 9]);
		expect(paginationRange(9, 10, { ...options, showLastPage: false })).toStrictEqual([1, "ellipsis", 8, 9, 10]);
	});
});

describe("Pagination layouts", () => {
	it("jumps to the first page from its edge button, on a small strip", async () => {
		const onChange = jest.fn();
		await render(<Pagination page={6} pageCount={12} onChange={onChange} pages="numbers" arrows="icons" showEdges size="sm" />);

		await fireEvent.press(screen.getByRole("button", { name: "First page" }));

		expect(onChange).toHaveBeenLastCalledWith(1);
	});

	it("shows only the pages when its arrows are off", async () => {
		await render(<Pagination page={2} pageCount={3} onChange={jest.fn()} pages="numbers" arrows="none" testID="pager" />);

		expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
		expect(screen.getByRole("button", { name: "Page 3" })).toBeOnTheScreen();
	});

	it("labels its arrows with words, ids and all, on a ghost strip", async () => {
		await render(<Pagination page={2} pageCount={3} onChange={jest.fn()} pages="numbers" variant="ghost" testID="pager" />);

		expect(screen.getByTestId("pager-previous")).toBeOnTheScreen();
		expect(screen.getByTestId("pager-next")).toBeOnTheScreen();
	});
});
