// @vitest-environment jsdom
// The stepper's keyboard and its edges. Arrow keys walk the nav's triggers and wrap at both ends, Home and End jump,
// any other key is left alone; a trigger outside a nav has no siblings to move to. Two contents for one step count
// separately, so removing one keeps the tab pointing at the other. The hooks refuse to run outside their parts.
import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Stepper, StepperContent, StepperItem, StepperNav, StepperPanel, StepperTrigger, useStepItem, useStepper } from "../stepper";

afterEach((): void => {
	cleanup();
});

const TITLES: readonly string[] = ["First", "Second", "Third"];

function Steps(): React.JSX.Element {
	return (
		<Stepper value={1}>
			<StepperNav aria-label="Progress">
				{TITLES.map((title: string, index: number): React.JSX.Element => (
					<StepperItem key={title} step={index + 1}>
						<StepperTrigger>{title}</StepperTrigger>
					</StepperItem>
				))}
			</StepperNav>
		</Stepper>
	);
}

function tab(name: string): HTMLElement {
	return screen.getByRole("tab", { name });
}

function press(target: HTMLElement, key: string): boolean {
	return fireEvent.keyDown(target, { key });
}

describe("stepper keyboard", () => {
	it("walks the triggers with the arrows, wraps at both ends, jumps with Home and End, and ignores other keys", (): void => {
		render(<Steps />);
		press(tab("First"), "ArrowRight");
		expect(document.activeElement).toBe(tab("Second"));
		press(tab("Second"), "ArrowDown");
		expect(document.activeElement).toBe(tab("Third"));
		press(tab("Third"), "ArrowRight");
		expect(document.activeElement).toBe(tab("First"));
		press(tab("First"), "ArrowUp");
		expect(document.activeElement).toBe(tab("Third"));
		press(tab("Third"), "ArrowLeft");
		expect(document.activeElement).toBe(tab("Second"));
		press(tab("Second"), "Home");
		expect(document.activeElement).toBe(tab("First"));
		press(tab("First"), "End");
		expect(document.activeElement).toBe(tab("Third"));
		// Not handled: the event is not cancelled.
		expect(press(tab("Third"), "Enter")).toBe(true);
	});

	it("leaves a trigger outside a nav alone", (): void => {
		render(
			<Stepper value={1}>
				<StepperItem step={1}>
					<StepperTrigger>Lonely</StepperTrigger>
				</StepperItem>
			</Stepper>,
		);
		expect(press(tab("Lonely"), "ArrowRight")).toBe(true);
	});

	it("counts two contents for one step apart, so dropping one keeps the tab's panel link", (): void => {
		function Twice({ both }: { readonly both: boolean }): React.JSX.Element {
			return (
				<Stepper value={1}>
					<StepperNav aria-label="Progress">
						<StepperItem step={1}>
							<StepperTrigger>Only</StepperTrigger>
						</StepperItem>
					</StepperNav>
					<StepperPanel>
						<StepperContent value={1}>One</StepperContent>
						{both ? <StepperContent value={1}>Again</StepperContent> : null}
					</StepperPanel>
				</Stepper>
			);
		}
		const { rerender } = render(<Twice both />);
		expect(tab("Only").getAttribute("aria-controls")).not.toBeNull();
		rerender(<Twice both={false} />);
		expect(tab("Only").getAttribute("aria-controls")).not.toBeNull();
	});

	it("refuses to read the stepper or the step outside them", (): void => {
		expect((): void => {
			renderHook(useStepper);
		}).toThrow("useStepper must be used within a Stepper");
		expect((): void => {
			renderHook(useStepItem);
		}).toThrow("useStepItem must be used within a StepperItem");
	});
});
