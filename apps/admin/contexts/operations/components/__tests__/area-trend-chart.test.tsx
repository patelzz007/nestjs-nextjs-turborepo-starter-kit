// @vitest-environment jsdom
// The console's history chart: clock times along the bottom for a day or less and dates beyond, a tooltip headed by
// the moment in full, and a chart (or a sparkline) for any number of rows, none included.
import { cleanup, render } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { formatClock, formatDateTimeShort } from "../../lib/ops-format";
import { AreaTrendChart, momentLabel, tickFormatter } from "../area-trend-chart";

const AT = Date.UTC(2026, 10, 24, 9, 30);
const DAY_MS = 86_400_000;

afterEach((): void => {
	cleanup();
});

describe("tickFormatter", () => {
	it("labels ticks with clock times within a day, and dates beyond", () => {
		expect(tickFormatter(DAY_MS)(AT)).toBe(formatClock(AT));
		expect(tickFormatter(DAY_MS + 1)(AT)).toBe(new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" }).format(AT));
	});
});

describe("momentLabel", () => {
	it("heads the tooltip with the hovered moment, or nothing without one", () => {
		expect(momentLabel("", [{ payload: { at: AT } }])).toBe(formatDateTimeShort(AT));
		expect(momentLabel("", [{ payload: {} }])).toBe("");
		expect(momentLabel("", [])).toBe("");
	});
});

describe("AreaTrendChart", () => {
	const SERIES = [{ key: "cpu", label: "CPU", color: "var(--chart-1)" }];

	it("draws a chart for its rows, a sparkline, and an empty chart", () => {
		const rows = [
			{ at: AT, cpu: 10 },
			{ at: AT + DAY_MS * 2, cpu: 30 },
		];
		const { container, rerender } = render(<AreaTrendChart title="CPU" rows={rows} series={SERIES} format={String} domain={[0, 100]} />, { wrapper: UiKitTestProviders });
		expect(container.querySelector('[aria-label="CPU"]')).not.toBeNull();

		rerender(<AreaTrendChart title="CPU" rows={rows} series={SERIES} format={String} sparkline />);
		rerender(<AreaTrendChart title="CPU" rows={[]} series={SERIES} format={String} />);
		expect(container.querySelector('[aria-label="CPU"]')).not.toBeNull();
	});
});
