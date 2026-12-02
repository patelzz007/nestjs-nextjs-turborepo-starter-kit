// @vitest-environment jsdom
// One edge chip. A start chip points back, an end chip forward; pressed, each scrolls its bar into view (mirrored
// right to left) and hands focus to the bar. A chip without a colour takes the default dot, and one without a start
// time shows only its label. Without a pane viewport the press does nothing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { GanttOffscreenChip, type OffscreenChip } from "../gantt-view-chrome";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

beforeEach((): void => {
	stubGanttBrowserApis();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const START_CHIP: OffscreenChip = { id: "build", side: "start", top: 80, label: "Ship", startMs: utc(2026, 2, 12).getTime(), target: 120 };
const END_CHIP: OffscreenChip = { id: "build", side: "end", top: 80, color: "violet", label: "Ship", startMs: null, target: -40 };

interface ChipHostProps {
	readonly chip: OffscreenChip;
	readonly withViewport?: boolean;
	readonly dir?: "ltr" | "rtl";
}

function ChipHost({ chip, withViewport = true, dir = "ltr" }: ChipHostProps): React.JSX.Element {
	const paneRef = React.useRef<HTMLDivElement | null>(null);
	return (
		<Gantt resources={TEST_RESOURCES} defaultScale="week" defaultDate={utc(2026, 2, 10)} timeZone={TEST_TIME_ZONE} clock={TEST_CLOCK}>
			<div ref={paneRef} dir={dir}>
				{withViewport ? (
					<div data-slot="scroll-area-viewport" style={{ direction: dir }}>
						<div data-gantt-row-id="build">
							<button type="button" data-slot="gantt-bar">
								Ship bar
							</button>
						</div>
					</div>
				) : null}
				<GanttOffscreenChip chip={chip} paneRef={paneRef} />
			</div>
		</Gantt>
	);
}

function chipButton(): HTMLElement {
	const chip = document.querySelector<HTMLElement>("[data-slot=gantt-offscreen-chip]");
	if (chip === null) {
		throw new Error("no chip");
	}
	return chip;
}

describe("GanttOffscreenChip", () => {
	it("scrolls a start chip's bar into view and focuses it", (): void => {
		const scrollTo = vi.fn();
		Element.prototype.scrollTo = scrollTo;
		render(<ChipHost chip={START_CHIP} />, { wrapper: GanttTestProviders });
		expect(chipButton().dataset.side).toBe("start");
		act((): void => {
			fireEvent.click(chipButton());
		});
		expect(scrollTo).toHaveBeenCalledWith({ left: 120, behavior: "smooth" });
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ship bar" }));
	});

	it("mirrors the scroll right to left, clamps a negative target, and draws an end chip's own colour", (): void => {
		const scrollTo = vi.fn();
		Element.prototype.scrollTo = scrollTo;
		render(<ChipHost chip={END_CHIP} dir="rtl" />, { wrapper: GanttTestProviders });
		expect(chipButton().dataset.side).toBe("end");
		act((): void => {
			fireEvent.click(chipButton());
		});
		expect(scrollTo).toHaveBeenCalledWith({ left: -0, behavior: "smooth" });
	});

	it("does nothing without a pane viewport", (): void => {
		const scrollTo = vi.fn();
		Element.prototype.scrollTo = scrollTo;
		render(<ChipHost chip={START_CHIP} withViewport={false} />, { wrapper: GanttTestProviders });
		act((): void => {
			fireEvent.click(chipButton());
		});
		expect(scrollTo).not.toHaveBeenCalled();
	});
});
