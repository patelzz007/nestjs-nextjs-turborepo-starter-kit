// @vitest-environment jsdom
// The select examples' trigger labels: a value the options know draws its own label, and a value they do not know
// (stale data, a renamed option) falls back to the raw value instead of an empty trigger.
import { cleanup, render } from "@testing-library/react";
import type * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { describeFruits } from "../select-12";
import { formatItem } from "../select-2";
import { formatPlan } from "../select-6";
import { formatStatus as formatStatus17 } from "../select-17";
import { formatUser } from "../select-18";
import { formatStatus as formatStatus19 } from "../select-19";
import { formatCountry } from "../select-25";
import { formatStatus as formatStatus26 } from "../select-26";
import { formatMember } from "../select-29";
import { formatPriority } from "../select-30";
import { formatFont } from "../select-31";
import { formatCategory } from "../select-32";

type Formatter = (value: string) => React.ReactNode;

const FORMATTERS: readonly (readonly [string, Formatter])[] = [
	["select-2", formatItem],
	["select-6", formatPlan],
	["select-17", formatStatus17],
	["select-18", formatUser],
	["select-19", formatStatus19],
	["select-25", formatCountry],
	["select-26", formatStatus26],
	["select-29", formatMember],
	["select-30", formatPriority],
	["select-31", formatFont],
	["select-32", formatCategory],
];

const UNKNOWN_VALUE = "no-such-option";

afterEach((): void => {
	cleanup();
});

describe("select example trigger labels", () => {
	it.each(FORMATTERS)("%s shows a value its options do not know as the raw value", (_name: string, format: Formatter) => {
		const { container } = render(<>{format(UNKNOWN_VALUE)}</>);
		expect(container.textContent).toBe(UNKNOWN_VALUE);
	});

	it("summarises the fruit picks: a prompt, one fruit's label (or its raw value), or a count", () => {
		expect(describeFruits([])).toBe("Select fruits");
		expect(describeFruits(["watermelon"])).toBe("Watermelon");
		expect(describeFruits([UNKNOWN_VALUE])).toBe(UNKNOWN_VALUE);
		expect(describeFruits(["watermelon", UNKNOWN_VALUE])).toBe("2 fruits selected");
	});
});
