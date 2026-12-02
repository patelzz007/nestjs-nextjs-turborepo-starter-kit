// @vitest-environment jsdom
// The scrollspy off its common path. An anchor that names no section ("#") neither scrolls nor marks anything; a
// spy with no anchors ignores scrolling; a target that wraps a ScrollArea scrolls its viewport.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Scrollspy } from "../scrollspy";

const INITIAL_SYNC_DELAY_MS = 100;
const SECTION_TOP = 400;

beforeEach((): void => {
	vi.useFakeTimers();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

function ViewportFixture({ anchor }: { readonly anchor: string }): React.JSX.Element {
	const targetRef = React.useRef<HTMLDivElement | null>(null);
	return (
		<>
			<Scrollspy targetRef={targetRef} smooth={false}>
				<a href={`#${anchor}`} data-scrollspy-anchor={anchor}>
					Go
				</a>
			</Scrollspy>
			<div ref={targetRef}>
				<div data-slot="scroll-area-viewport" data-testid="viewport">
					<section id="usage">Usage</section>
				</div>
			</div>
		</>
	);
}

function EmptyFixture(): React.JSX.Element {
	const targetRef = React.useRef<HTMLDivElement | null>(null);
	return (
		<>
			<Scrollspy targetRef={targetRef}>
				<span>No anchors</span>
			</Scrollspy>
			<div ref={targetRef} data-testid="target" />
		</>
	);
}

describe("Scrollspy edges", () => {
	it("scrolls the ScrollArea viewport inside its target", (): void => {
		render(<ViewportFixture anchor="usage" />);
		const viewport = screen.getByTestId("viewport");
		const scrollTo = vi.fn<(options?: ScrollToOptions) => void>();
		Object.defineProperty(viewport, "scrollTo", { configurable: true, value: scrollTo });
		const section = document.getElementById("usage");
		if (section === null) {
			throw new Error("no section");
		}
		Object.defineProperty(section, "offsetTop", { configurable: true, value: SECTION_TOP });
		fireEvent.click(screen.getByRole("link", { name: "Go" }));
		expect(scrollTo).toHaveBeenCalledWith({ top: SECTION_TOP, left: 0, behavior: "auto" });
		expect(screen.getByRole("link", { name: "Go" }).getAttribute("data-active")).toBe("true");
	});

	it("neither scrolls nor marks an anchor that names no section", (): void => {
		render(<ViewportFixture anchor="" />);
		act((): void => {
			vi.advanceTimersByTime(INITIAL_SYNC_DELAY_MS);
		});
		fireEvent.click(screen.getByRole("link", { name: "Go" }));
		expect(screen.getByRole("link", { name: "Go" }).hasAttribute("data-active")).toBe(false);
	});

	it("skips an anchor that has since lost its attribute, and ignores a scroll outside its target", (): void => {
		const onUpdate = vi.fn<(id: string) => void>();
		function TwoAnchors(): React.JSX.Element {
			const targetRef = React.useRef<HTMLDivElement | null>(null);
			return (
				<>
					<Scrollspy targetRef={targetRef} onUpdate={onUpdate} history={false}>
						<a href="#first" data-scrollspy-anchor="first">
							First
						</a>
						<a href="#usage" data-scrollspy-anchor="usage">
							Second
						</a>
					</Scrollspy>
					<div ref={targetRef} data-testid="target">
						<section id="usage">Usage</section>
					</div>
					<div data-testid="elsewhere" />
				</>
			);
		}
		render(<TwoAnchors />);
		// The page took the first anchor's attribute away after the spy found it.
		screen.getByRole("link", { name: "First" }).removeAttribute("data-scrollspy-anchor");

		fireEvent.scroll(screen.getByTestId("elsewhere"));
		expect(onUpdate).not.toHaveBeenCalled();

		fireEvent.scroll(screen.getByTestId("target"));
		// The section is at the top (jsdom lays nothing out); the anchor without its attribute is passed over.
		expect(onUpdate).toHaveBeenCalledExactlyOnceWith("usage");
		expect(screen.getByRole("link", { name: "First" }).hasAttribute("data-active")).toBe(false);
	});

	it("ignores scrolling when it has no anchors", (): void => {
		render(<EmptyFixture />);
		act((): void => {
			vi.advanceTimersByTime(INITIAL_SYNC_DELAY_MS);
			fireEvent.scroll(screen.getByTestId("target"));
		});
		expect(screen.getByText("No anchors")).toBeTruthy();
	});
});
