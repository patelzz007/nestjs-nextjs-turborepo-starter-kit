// @vitest-environment jsdom
// The landing header's scroll flag: false on the server's paint (it cannot know the scroll), then the page's own.
import { act, cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { useScrolledPast } from "@/components/landing/use-scrolled-past";

const THRESHOLD_PX = 40;

function Probe(): React.JSX.Element {
	return <p>{useScrolledPast(THRESHOLD_PX) ? "past" : "top"}</p>;
}

afterEach(() => {
	cleanup();
	window.scrollY = 0;
});

describe("useScrolledPast", () => {
	it("reads as not scrolled on the server", () => {
		expect(renderToString(<Probe />)).toContain("top");
	});

	it("follows the page's scroll in the browser", () => {
		render(<Probe />);
		expect(screen.getByText("top")).toBeTruthy();

		act(() => {
			window.scrollY = THRESHOLD_PX + 1;
			window.dispatchEvent(new Event("scroll"));
		});
		expect(screen.getByText("past")).toBeTruthy();
	});
});
