// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { TimeSeriesDefinition } from "@workspace/ui/components/time-series-chart";
import { afterEach, describe, expect, it } from "vitest";

import { opsAlert } from "@/testing/ops-fixtures";

import { MetricChart } from "../metric-chart";
import { OpenAlertsList } from "../open-alerts-list";
import { PROVIDER_LABELS, ProviderIcon } from "../provider-icon";
import { SparkStatCard } from "../spark-stat-card";

afterEach(() => {
	cleanup();
});

function formatPercent(value: number): string {
	return `${value.toFixed(0)}%`;
}

describe("ProviderIcon", () => {
	it("draws each cloud's own logo, and plain icons for a laptop or another machine", () => {
		const { container } = render(
			<div>
				<ProviderIcon provider="DIGITALOCEAN" />
				<ProviderIcon provider="LINODE" />
				<ProviderIcon provider="VULTR" />
				<ProviderIcon provider="HETZNER" />
				<ProviderIcon provider="LOCAL" />
				<ProviderIcon provider="OTHER" />
			</div>,
		);
		const logos = container.querySelectorAll('svg[role="img"] path');

		expect(logos).toHaveLength(4);
		expect(container.querySelectorAll("svg")).toHaveLength(6);
		expect(PROVIDER_LABELS.LINODE).toBe("Linode");
	});
});

describe("SparkStatCard", () => {
	it("shows the figure, what it is made of, and how it moved — in words as well as the arrow", () => {
		render(
			<SparkStatCard
				title="Memory"
				value="64%"
				detail="41.3 GB of 64.0 GB"
				change={{ delta: 12, label: "12 pts higher than 24 hours ago", higherIsWorse: true }}
				points={[]}
				format={formatPercent}
			/>,
		);

		expect(screen.getByText("Memory")).toBeDefined();
		expect(screen.getByText("64%")).toBeDefined();
		expect(screen.getByText("41.3 GB of 64.0 GB")).toBeDefined();
		expect(screen.getByText("12 pts higher than 24 hours ago")).toBeDefined();
	});

	it("colours a move for the better as good, and no move as neutral", () => {
		const { container } = render(
			<div>
				<SparkStatCard
					title="Memory"
					value="40%"
					detail="25.6 GB of 64.0 GB"
					change={{ delta: -8, label: "8 pts lower than 24 hours ago", higherIsWorse: true }}
					points={[]}
					format={formatPercent}
				/>
				<SparkStatCard
					title="Disk"
					value="50%"
					detail="250 GB of 500 GB"
					change={{ delta: 0, label: "Same as 24 hours ago", higherIsWorse: true }}
					points={[]}
					format={formatPercent}
				/>
				<SparkStatCard
					title="Requests"
					value="1,200 / s"
					detail="Across every server"
					change={{ delta: 200, label: "200 more than 24 hours ago", higherIsWorse: false }}
					points={[]}
					format={formatPercent}
				/>
			</div>,
		);

		expect(container.querySelectorAll("svg.text-success")).toHaveLength(2);
		expect(container.querySelectorAll("svg.text-muted-foreground")).toHaveLength(1);
		expect(container.querySelector("svg.lucide-trending-down")).not.toBeNull();
		expect(container.querySelector("svg.lucide-minus")).not.toBeNull();
	});

	it("leaves the change line out when there is no history", () => {
		render(<SparkStatCard title="CPU" value="—" detail="Not reporting" change={null} points={[]} format={formatPercent} />);

		expect(screen.queryByText(/than .* ago/)).toBeNull();
	});
});

describe("MetricChart", () => {
	it("says it is loading until there are two points to draw, and that there is no data once loaded", () => {
		const series: readonly TimeSeriesDefinition<"cpu">[] = [{ key: "cpu", label: "CPU", color: "chart-1" }];
		const { rerender } = render(<MetricChart title="CPU" rows={[]} series={series} format={formatPercent} loading />);
		expect(screen.getByText("Loading…")).toBeDefined();

		rerender(<MetricChart title="CPU" rows={[]} series={series} format={formatPercent} />);
		expect(screen.getByText("No data in this range yet.")).toBeDefined();
	});
});

describe("OpenAlertsList", () => {
	it("counts the open alerts in the singular and the plural", () => {
		const { rerender } = render(<OpenAlertsList alerts={[opsAlert()]} />);
		expect(screen.getByText("1 open alert")).toBeDefined();

		rerender(<OpenAlertsList alerts={[opsAlert(), opsAlert({ id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2a02" })]} />);
		expect(screen.getByText("2 open alerts")).toBeDefined();
	});
});
