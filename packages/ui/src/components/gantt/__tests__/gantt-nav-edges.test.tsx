// @vitest-environment jsdom
// The nav bar's other shapes: default-size icon buttons, custom and disabled tooltips on the step buttons, the scale
// switcher's hover tooltip (its default, a custom one, none), the date picker ignoring a deselect, a sticky nav, and a
// server render where Today has no clock to name the date from.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { GanttDatePicker, GanttNav, GanttNavNext, GanttNavPrev, GanttNavToday, GanttScaleSwitcher } from "../gantt-nav";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const TOOLTIP_WAIT_MS = 1500;

type GanttProps = Partial<React.ComponentProps<typeof Gantt>>;

function Harness({ children, ...props }: GanttProps & { readonly children: React.ReactNode }): React.JSX.Element {
	return (
		<Gantt defaultScale="week" defaultDate={utc(2026, 2, 10)} timeZone={TEST_TIME_ZONE} clock={TEST_CLOCK} {...props}>
			{children}
		</Gantt>
	);
}

beforeEach((): void => {
	stubGanttBrowserApis();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/** A mouse coming to rest on `element`: React derives pointer-enter from pointer-over; tooltips open on mouse-enter. */
function hover(element: HTMLElement): void {
	fireEvent.pointerOver(element, { pointerType: "mouse" });
	fireEvent.mouseEnter(element);
	fireEvent.mouseMove(element);
}

function tooltipText(): string | null {
	return document.querySelector("[data-slot=tooltip-content]")?.textContent ?? null;
}

describe("gantt nav edges", (): void => {
	it("draws default-size icon buttons, with custom or no tooltips", (): void => {
		render(
			<Harness navButtonSize="default">
				<GanttNav>
					<GanttNavPrev tooltip="Earlier" />
					<GanttNavNext tooltip={null} />
				</GanttNav>
			</Harness>,
			{ wrapper: GanttTestProviders },
		);

		expect(screen.getByRole("button", { name: "Previous" }).getAttribute("data-size")).not.toBe("icon-sm");
		expect(screen.getByRole("button", { name: "Next" }).getAttribute("data-slot")).toBe("gantt-nav-next");
	});

	it("names the scale switcher in its hover tooltip, or a custom tooltip, or none", async (): Promise<void> => {
		const { rerender } = render(
			<Harness>
				<GanttScaleSwitcher />
			</Harness>,
			{ wrapper: GanttTestProviders },
		);
		hover(screen.getByRole("button", { name: /Select view/u }));
		await waitFor(
			(): void => {
				expect(tooltipText()).toBe("Select view");
			},
			{ timeout: TOOLTIP_WAIT_MS },
		);

		rerender(
			<Harness>
				<GanttScaleSwitcher tooltip="Change the scale" />
			</Harness>,
		);
		await waitFor((): void => {
			expect(tooltipText()).toBe("Change the scale");
		});

		rerender(
			<Harness>
				<GanttScaleSwitcher tooltip={null} />
			</Harness>,
		);
		await waitFor((): void => {
			expect(tooltipText()).toBeNull();
		});
	});

	it("keeps the date when the picker's selected day is clicked again", async (): Promise<void> => {
		const onDateChange = vi.fn<(date: Date) => void>();
		render(
			<Harness onDateChange={onDateChange}>
				<GanttDatePicker />
			</Harness>,
			{ wrapper: GanttTestProviders },
		);

		fireEvent.click(screen.getByRole("button", { name: "Go to date" }));
		const selected = await screen.findByRole("button", { name: /10th/u });
		fireEvent.click(selected);

		expect(onDateChange).not.toHaveBeenCalled();
		const other = await screen.findByRole("button", { name: /12th/u });
		fireEvent.click(other);
		expect(onDateChange).toHaveBeenCalledOnce();
	});

	it("sticks a nav to the top when asked", (): void => {
		render(
			<Harness stickyNav>
				<GanttNav data-testid="nav" />
			</Harness>,
			{ wrapper: GanttTestProviders },
		);

		expect(screen.getByTestId("nav").className).toMatch(/sticky/u);
	});

	it("renders Today on a server, with no clock to name the date", (): void => {
		const html = renderToString(
			<GanttTestProviders>
				<Harness>
					<GanttNavToday />
				</Harness>
			</GanttTestProviders>,
		);

		expect(html).toContain("Today");
	});
});
