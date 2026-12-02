// @vitest-environment jsdom
// The cascader suites' own helpers, on the paths a passing suite never takes. Asking for the search field before the
// popup has one says so, rather than handing back nothing; a row without a label reads as an empty name.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { optionNames, searchField } from "../cascader-test-fixtures";

afterEach((): void => {
	cleanup();
});

describe("cascader test fixtures", () => {
	it("says the search field is not mounted when only the trigger is", (): void => {
		render(
			<button type="button" role="combobox" aria-expanded={false} aria-controls="produce-popup">
				Produce
			</button>,
		);

		expect(searchField).toThrow("The cascader search field is not mounted");
	});

	it("reads a row without a label as an empty name", (): void => {
		render(
			<div role="listbox" aria-label="Produce">
				<div role="option" aria-selected={false}>
					<span className="truncate">Apples</span>
				</div>
				<div role="option" aria-selected={false}>
					Unlabelled
				</div>
			</div>,
		);

		expect(optionNames()).toStrictEqual(["Apples", ""]);
	});
});
