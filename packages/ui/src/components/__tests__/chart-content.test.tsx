// @vitest-environment jsdom
// The tooltip and legend content in their other shapes: hidden while inactive or empty, the heading hidden, formatted,
// read from a label key or from the config, a lone series nesting its heading beside a line or dashed indicator,
// config icons, a caller's formatter, text and missing values, hidden entries skipped, a series named through its
// row's own data, a series outside the config named by its own (or numeric) name; the legend empty, on top and
// without icons; a themed config's style and a colourless entry left out of it; and the context guard.
import { cleanup, render, screen } from "@testing-library/react";
import { Star } from "lucide-react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChartContainer, ChartLegendContent, ChartStyle, ChartTooltipContent, type ChartConfig } from "../chart";

const CONFIG: ChartConfig = {
	salesMinor: { label: "Sales", color: "var(--chart-1)" },
	visits: { label: "Visits", icon: Star, theme: { light: "#111111", dark: "#eeeeee" } },
	refunds: { label: "Refunds", color: "var(--chart-3)" },
	"Sep 1": { label: "First of September", color: "var(--chart-4)" },
};

type TooltipProps = React.ComponentProps<typeof ChartTooltipContent>;
type Payload = NonNullable<TooltipProps["payload"]>;

const SALES: Payload = [{ name: "salesMinor", dataKey: "salesMinor", value: 1200, graphicalItemId: "sales" }];

const MIXED: Payload = [
	{ name: "salesMinor", dataKey: "salesMinor", value: 1200, graphicalItemId: "sales" },
	{ name: "visits", dataKey: "visits", value: "many", graphicalItemId: "visits" },
	{ name: "refunds", dataKey: "refunds", graphicalItemId: "refunds" },
	{ name: "hidden", dataKey: "hidden", value: 1, type: "none", graphicalItemId: "hidden" },
	{ name: "row", dataKey: "row", value: 3, graphicalItemId: "row", payload: { row: "refunds" } },
];

type NestingIndicator = "line" | "dashed";

/** The indicators beside which a lone series nests its heading (a dot keeps it on top). */
const NESTING_INDICATORS: readonly NestingIndicator[] = ["line", "dashed"];

afterEach((): void => {
	cleanup();
});

function tooltip(props: Partial<TooltipProps>): ReturnType<typeof render> {
	return render(
		<ChartContainer config={CONFIG}>
			<ChartTooltipContent active label="Sep 1" payload={SALES} {...props} />
		</ChartContainer>,
	);
}

function headingFromValue(value: React.ReactNode): React.ReactNode {
	return <>Heading: {value}</>;
}

function formatRow(value: React.ReactNode, name: React.ReactNode): React.ReactNode {
	return (
		<span>
			{name}={value}
		</span>
	);
}

function noop(): void {
	// a callback the test does not observe
}

describe("ChartTooltipContent shapes", () => {
	it("renders nothing while inactive or empty", () => {
		const { container, rerender } = tooltip({ active: false });
		expect(container.querySelector(".grid")).toBeNull();
		rerender(
			<ChartContainer config={CONFIG}>
				<ChartTooltipContent active payload={[]} />
			</ChartContainer>,
		);
		expect(container.querySelector(".min-w-32")).toBeNull();
	});

	it("names the heading from the config, formats it, reads a label key, or hides it", () => {
		tooltip({});
		expect(screen.getByText("First of September")).toBeTruthy();
		cleanup();

		tooltip({ labelFormatter: headingFromValue });
		expect(screen.getByText("Heading: First of September")).toBeTruthy();
		cleanup();

		tooltip({ labelKey: "salesMinor" });
		expect(screen.getAllByText("Sales").length).toBeGreaterThan(1);
		cleanup();

		tooltip({ label: undefined, labelKey: "missing" });
		expect(screen.queryByText("First of September")).toBeNull();
		cleanup();

		tooltip({ hideLabel: true });
		expect(screen.queryByText("First of September")).toBeNull();
	});

	it.each(NESTING_INDICATORS)("nests a lone series' heading beside a %s indicator", (indicator: NestingIndicator) => {
		tooltip({ indicator });
		expect(screen.getByText("First of September")).toBeTruthy();
	});

	it("draws config icons, text values and missing values, skips hidden entries and names a series from its row", () => {
		tooltip({ payload: MIXED, hideIndicator: true, color: "red" });

		expect(screen.getByText("many")).toBeTruthy();
		expect(screen.queryByText("hidden")).toBeNull();
		expect(screen.getAllByText("Refunds").length).toBe(2);
	});

	// Regression: the config lookup validated the WHOLE recharts entry as plain JSON, so any field that is not —
	// `unit: undefined`, a function, a Date in the row — dropped the series' configured label for its raw key.
	it("keeps a series' configured label when its entry carries fields that are not plain JSON", () => {
		tooltip({
			label: undefined,
			payload: [{ name: "salesMinor", dataKey: "salesMinor", value: 5, unit: undefined, graphicalItemId: "sales", payload: { day: new Date(0) } }],
		});

		expect(screen.getAllByText("Sales").length).toBeGreaterThan(0);
		expect(screen.queryByText("salesMinor")).toBeNull();
	});

	it("names a series from its row's own data even when the row holds a date", () => {
		tooltip({ label: undefined, payload: [{ name: "row", dataKey: "row", value: 3, graphicalItemId: "row", payload: { row: "refunds", day: new Date(0) } }] });

		expect(screen.getAllByText("Refunds").length).toBeGreaterThan(0);
	});

	it("hands each row to a caller's formatter", () => {
		tooltip({ payload: MIXED, formatter: formatRow });
		expect(screen.getByText("salesMinor=1200")).toBeTruthy();
	});
});

describe("ChartLegendContent shapes", () => {
	it("renders nothing without entries, sits on top, and leaves icons out when asked", () => {
		const { container, rerender } = render(
			<ChartContainer config={CONFIG}>
				<ChartLegendContent payload={[]} />
			</ChartContainer>,
		);
		expect(container.querySelector(".justify-center")).toBeNull();

		rerender(
			<ChartContainer config={CONFIG}>
				<ChartLegendContent
					position="top"
					hideIcon
					payload={[
						{ value: "visits", dataKey: "visits", color: "#111" },
						{ value: "none", dataKey: "none", type: "none" },
					]}
				/>
			</ChartContainer>,
		);
		expect(container.querySelector(".pb-3")?.textContent).toBe("Visits");
		expect(container.querySelector("svg.lucide-star")).toBeNull();

		rerender(
			<ChartContainer config={CONFIG}>
				<ChartLegendContent payload={[{ value: "visits", dataKey: "visits", color: "#111" }]} />
			</ChartContainer>,
		);
		expect(container.querySelector("svg.lucide-star")).not.toBeNull();
	});

	it("names an entry with no data key of its own by its value", () => {
		const { container } = render(
			<ChartContainer config={CONFIG}>
				<ChartLegendContent payload={[{ value: "refunds", color: "#333" }]} />
			</ChartContainer>,
		);

		expect(container.querySelector(".justify-center")?.textContent).toBe("Refunds");
	});
});

describe("ChartTooltipContent series outside the config", () => {
	it("names a series the config does not know by its own name, numbers included", () => {
		const UNKNOWN: Payload = [
			{ name: "returns", dataKey: "returns", value: 4, graphicalItemId: "returns" },
			{ name: 2026, dataKey: 2026, value: 9, graphicalItemId: "year" },
		];
		tooltip({ payload: UNKNOWN });

		expect(screen.getByText("returns")).toBeTruthy();
		expect(screen.getByText("2026")).toBeTruthy();
	});
});

describe("ChartStyle and the context guard", () => {
	it("writes a themed series' colour per theme", () => {
		const ref = React.createRef<HTMLStyleElement>();
		render(<ChartStyle ref={ref} id="themed" config={CONFIG} />);

		expect(ref.current?.textContent).toContain("--color-visits: #111111;");
		expect(ref.current?.textContent).toContain("--color-visits: #eeeeee;");
	});

	it("writes no colour line for a series whose colour is empty", () => {
		const ref = React.createRef<HTMLStyleElement>();
		render(<ChartStyle ref={ref} id="plain" config={{ plain: { label: "Plain", color: "" }, salesMinor: { label: "Sales", color: "red" } }} />);

		expect(ref.current?.textContent).toContain("--color-salesMinor: red;");
		expect(ref.current?.textContent).not.toContain("--color-plain");
	});

	it("throws when the content is used outside a chart", () => {
		const consoleError = vi.spyOn(console, "error").mockImplementation(noop);
		expect((): void => {
			render(<ChartLegendContent payload={[]} />);
		}).toThrow(/ChartContainer/u);
		consoleError.mockRestore();
	});
});
