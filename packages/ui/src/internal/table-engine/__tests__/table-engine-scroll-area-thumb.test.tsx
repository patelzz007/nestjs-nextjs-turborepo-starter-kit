// @vitest-environment jsdom
// The sticky-header grid's own vertical scrollbar, used. With a body taller than its viewport the overlay shows; its
// thumb drags the viewport (another pointer, or a drag with no room, does nothing) and a press on the track jumps
// there. A table that mounts after the scroll area is picked up.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineScrollArea } from "../table-engine-scroll-area";
import { TableEngineTable } from "../table-engine-table";
import { TableEngineResizeObserverStub, TableEngineTestHarness } from "../testing/table-engine-test-harness";

const VIEWPORT_PX = 440;
const CONTENT_PX = 1_240;
const HEADER_PX = 40;
const FOOTER_PX = 30;

/** The viewport scrolls 1,240px of content through 440px; the head is 40px and a sticky foot 30px. */
function stubGeometry(): void {
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function clientHeight(this: HTMLElement): number {
		return this.getAttribute("data-slot") === "scroll-area-viewport" ? VIEWPORT_PX : 0;
	});
	vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function scrollHeight(this: HTMLElement): number {
		return this.getAttribute("data-slot") === "scroll-area-viewport" ? CONTENT_PX : 0;
	});
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
	vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(600);
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect(this: Element): DOMRect {
		if (this.tagName === "THEAD") {
			return new DOMRect(0, 0, 600, HEADER_PX);
		}
		if (this.tagName === "TFOOT") {
			return new DOMRect(0, VIEWPORT_PX - FOOTER_PX, 600, FOOTER_PX);
		}
		return new DOMRect(0, 0, 10, VIEWPORT_PX);
	});
}

/** A footer row whose cells stick to the bottom, as a totals row does. */
const STICKY_FOOT = (
	<tr>
		<td style={{ position: "sticky", bottom: 0 }}>Totals</td>
	</tr>
);

/** Frames run at once, so each sync lands before the next assertion. */
function runFramesNow(): void {
	vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback): number => {
		callback(0);
		return 1;
	});
	vi.spyOn(window, "cancelAnimationFrame").mockImplementation((): void => undefined);
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	HTMLElement.prototype.setPointerCapture = vi.fn();
	stubGeometry();
	runFramesNow();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function viewport(): HTMLElement {
	const found = document.querySelector<HTMLElement>('[data-slot="table-engine-scroll-area"] [data-slot="scroll-area-viewport"]');
	if (found === null) {
		throw new Error("no viewport");
	}
	return found;
}

function overlayParts(): { readonly track: HTMLElement; readonly thumb: HTMLElement } {
	const overlay = document.querySelector<HTMLElement>('[data-slot="table-engine-scrollbar-overlay"]');
	const track = overlay?.firstElementChild;
	const thumb = track?.firstElementChild;
	if (!(track instanceof HTMLElement) || !(thumb instanceof HTMLElement)) {
		throw new Error("no custom scrollbar");
	}
	return { track, thumb };
}

describe("TableEngineScrollArea custom vertical scrollbar", () => {
	it("drags the viewport by its thumb, ignores another pointer, and jumps on a track press", () => {
		render(
			<TableEngineTestHarness tableLayout={{ headerSticky: true }}>
				<TableEngineScrollArea>
					<TableEngineTable />
				</TableEngineScrollArea>
			</TableEngineTestHarness>,
		);
		act((): void => {
			fireEvent.scroll(viewport());
		});
		const { track, thumb } = overlayParts();

		act((): void => {
			fireEvent.pointerDown(thumb, { pointerId: 1, clientY: 50 });
			fireEvent.pointerMove(thumb, { pointerId: 7, clientY: 400 });
		});
		expect(viewport().scrollTop).toBe(0);
		act((): void => {
			fireEvent.pointerMove(thumb, { pointerId: 1, clientY: 150 });
			fireEvent.pointerUp(thumb, { pointerId: 7 });
			fireEvent.pointerUp(thumb, { pointerId: 1 });
		});
		expect(viewport().scrollTop).toBeGreaterThan(0);

		const dragged = viewport().scrollTop;
		act((): void => {
			fireEvent.pointerMove(thumb, { pointerId: 1, clientY: 300 });
		});
		expect(viewport().scrollTop).toBe(dragged);

		act((): void => {
			fireEvent.pointerDown(track, { pointerId: 2, clientY: 380 });
		});
		expect(viewport().scrollTop).toBeGreaterThan(dragged);

		// A press on the thumb itself is not a track press.
		act((): void => {
			fireEvent.pointerDown(thumb, { pointerId: 3, clientY: 10 });
			fireEvent.pointerCancel(thumb, { pointerId: 3 });
			fireEvent.lostPointerCapture(thumb, { pointerId: 3 });
		});
	});

	it("ends the track above a sticky footer", () => {
		render(
			<TableEngineTestHarness tableLayout={{ headerSticky: true }}>
				<TableEngineScrollArea>
					<TableEngineTable footerContent={STICKY_FOOT} />
				</TableEngineScrollArea>
			</TableEngineTestHarness>,
		);
		act((): void => {
			fireEvent.scroll(viewport());
		});
		const overlay = document.querySelector<HTMLElement>('[data-slot="table-engine-scrollbar-overlay"]');
		const trackHeight = Number.parseFloat(overlay?.style.getPropertyValue("--table-engine-scrollbar-track-height") ?? "");
		expect(trackHeight).toBe(VIEWPORT_PX - HEADER_PX - FOOTER_PX);
	});

	it("picks up a table that mounts after the scroll area", () => {
		function Later(): React.JSX.Element {
			const [shown, setShown] = React.useState(false);
			React.useEffect((): void => {
				setShown(true);
			}, []);
			return shown ? <TableEngineTable /> : <p>loading</p>;
		}
		render(
			<TableEngineTestHarness tableLayout={{ headerSticky: true }}>
				<TableEngineScrollArea>
					<Later />
				</TableEngineScrollArea>
			</TableEngineTestHarness>,
		);
		act((): void => {
			fireEvent.scroll(viewport());
		});

		expect(document.querySelector('[data-slot="table-engine-scrollbar-overlay"]')).not.toBeNull();
	});
});
