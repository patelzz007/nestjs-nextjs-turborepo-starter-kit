// @vitest-environment jsdom
// DataTable's detail panel on its own: beside a wide table it is a named aside that steps with the arrows and the
// stepper buttons (only where a step exists) and closes on Escape; a closed one takes no room; beside a narrow table
// it is a sheet whose own dismissal closes it.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { DetailPanel, type DetailPanelProps } from "../detail-panel";

interface Order {
	readonly id: string;
	readonly customer: string;
}

const LABELS = UI_KIT_LABELS_EN.dataTable;
const ORDER: Order = { id: "o-1", customer: "Ana" };

function renderOrder(order: Order): React.ReactNode {
	return <p>{order.customer}</p>;
}

afterEach((): void => {
	cleanup();
});

interface PanelSpies {
	readonly onStep: Mock<(step: -1 | 1) => void>;
	readonly onClose: Mock<() => void>;
}

function renderPanel(overrides: Partial<DetailPanelProps<Order>> = {}): PanelSpies {
	const onStep = vi.fn<(step: -1 | 1) => void>();
	const onClose = vi.fn<() => void>();
	render(
		<DetailPanel<Order>
			row={ORDER}
			detail={{ render: renderOrder, mode: "panel" }}
			isNarrow={false}
			canStepBack
			canStepForward
			labels={LABELS}
			onStep={onStep}
			onClose={onClose}
			{...overrides}
		/>,
		{ wrapper: UiKitTestProviders },
	);
	return { onStep, onClose };
}

describe("DetailPanel beside a wide table", () => {
	it("is named by the default label without a title reader, and steps and closes from the keyboard and buttons", (): void => {
		const { onStep, onClose } = renderPanel();
		const panel = screen.getByRole("complementary", { name: LABELS.detailPanelLabel });
		fireEvent.keyDown(panel, { key: "ArrowUp" });
		fireEvent.keyDown(panel, { key: "ArrowDown" });
		fireEvent.click(screen.getByRole("button", { name: LABELS.detailPanelPrevious }));
		fireEvent.click(screen.getByRole("button", { name: LABELS.detailPanelNext }));
		fireEvent.keyDown(panel, { key: "Escape" });
		expect(onStep.mock.calls).toEqual([[-1], [1], [-1], [1]]);
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("ignores the arrows with nowhere to step, and other keys", (): void => {
		const { onStep, onClose } = renderPanel({ canStepBack: false, canStepForward: false, detail: { render: renderOrder, title: (order: Order): string => order.customer } });
		const panel = screen.getByRole("complementary", { name: "Ana" });
		fireEvent.keyDown(panel, { key: "ArrowUp" });
		fireEvent.keyDown(panel, { key: "ArrowDown" });
		fireEvent.keyDown(panel, { key: "Tab" });
		expect(onStep).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
	});

	it("takes no room when closed", (): void => {
		renderPanel({ row: null });
		expect(screen.queryByRole("complementary")).toBeNull();
	});
});

describe("DetailPanel beside a narrow table", () => {
	it("opens as a sheet that closes through its own close button", (): void => {
		const { onClose } = renderPanel({ isNarrow: true });
		expect(screen.getByText("Ana")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: LABELS.detailPanelClose }));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("renders no body while closed", (): void => {
		renderPanel({ isNarrow: true, row: null });
		expect(screen.queryByText("Ana")).toBeNull();
	});
});
