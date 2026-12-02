// @vitest-environment jsdom
// Scrollspy following the document rather than a container: the URL hash picks the starting section, anchors written
// with or without `#` (and an empty or missing one) are read, per-anchor offsets win over the default (a blank or
// unreadable one falls back), clicks scroll the window without smoothing when asked, throttled scrolls run once now
// and once trailing, and unmounting with a trailing run pending cancels it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Scrollspy } from "../scrollspy";

const SECTION_TOPS: Readonly<Record<string, number>> = { intro: 0, usage: 400, api: 800 };

function placeSections(): void {
	for (const [id, top] of Object.entries(SECTION_TOPS)) {
		const section = document.getElementById(id);
		if (section !== null) {
			Object.defineProperty(section, "offsetTop", { configurable: true, value: top });
		}
	}
	Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: 300 });
	Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: 2000 });
}

function scrollWindowTo(top: number): void {
	Object.defineProperty(window, "scrollY", { configurable: true, value: top });
	act((): void => {
		fireEvent.scroll(window);
	});
}

function Page(props: Partial<React.ComponentProps<typeof Scrollspy>>): React.JSX.Element {
	return (
		<div>
			<Scrollspy {...props}>
				<a href="#intro" data-scrollspy-anchor="#intro">
					Intro
				</a>
				<a href="#usage" data-scrollspy-anchor="usage" data-scrollspy-offset="">
					Usage
				</a>
				<a href="#api" data-scrollspy-anchor="api" data-scrollspy-offset="lots">
					API
				</a>
				<a href="#nowhere" data-scrollspy-anchor="#">
					Nowhere
				</a>
				<a href="#missing" data-scrollspy-anchor="missing">
					Missing
				</a>
			</Scrollspy>
			<section id="intro">Intro text</section>
			<section id="usage">Usage text</section>
			<section id="api">API text</section>
		</div>
	);
}

const scrollTo = vi.fn<(options: ScrollToOptions) => void>();

beforeEach((): void => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
	Object.defineProperty(window, "scrollTo", { configurable: true, writable: true, value: scrollTo });
	scrollTo.mockClear();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	window.history.replaceState({}, "", "/");
});

describe("Scrollspy on the document", () => {
	it("starts at the section in the URL hash and follows window scrolling", () => {
		window.history.replaceState({}, "", "/#usage");
		const onUpdate = vi.fn<(id: string) => void>();
		render(<Page onUpdate={onUpdate} offset={10} />);
		placeSections();

		act((): void => {
			vi.advanceTimersByTime(100);
		});
		// Usage's offset attribute is blank, so the default offset applies: 400 - 10.
		expect(scrollTo).toHaveBeenCalledWith({ top: 390, left: 0, behavior: "smooth" });

		scrollWindowTo(820);
		expect(onUpdate).toHaveBeenLastCalledWith("api");
		scrollWindowTo(1700);
		expect(screen.getByText("Missing").getAttribute("data-active")).toBe("true");
	});

	it("scrolls the window without smoothing on a click, leaving the URL alone when asked", () => {
		render(<Page smooth={false} history={false} />);
		placeSections();

		fireEvent.click(screen.getByText("API"));
		fireEvent.click(screen.getByText("Nowhere"));
		fireEvent.click(screen.getByText("Missing"));

		expect(scrollTo).toHaveBeenCalledTimes(1);
		expect(scrollTo).toHaveBeenCalledWith({ top: 800, left: 0, behavior: "auto" });
		expect(window.location.hash).toBe("");
	});

	it("throttles scrolls to one now and one trailing, and cancels a pending trailing run on unmount", () => {
		const onUpdate = vi.fn<(id: string) => void>();
		const { unmount } = render(<Page onUpdate={onUpdate} throttleTime={200} />);
		placeSections();
		act((): void => {
			vi.advanceTimersByTime(100);
		});
		const afterInitialSync = onUpdate.mock.calls.length;

		scrollWindowTo(410);
		scrollWindowTo(820);
		expect(onUpdate).toHaveBeenCalledTimes(afterInitialSync + 1);
		act((): void => {
			vi.advanceTimersByTime(200);
		});
		expect(onUpdate).toHaveBeenCalledTimes(afterInitialSync + 2);

		scrollWindowTo(0);
		scrollWindowTo(410);
		unmount();
		act((): void => {
			vi.advanceTimersByTime(500);
		});
		expect(onUpdate).toHaveBeenCalledTimes(afterInitialSync + 2);
	});
});
