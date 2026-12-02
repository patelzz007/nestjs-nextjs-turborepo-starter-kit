// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MediaIslandPayload } from "../props";
import { docsMediaIslandElement } from "../element";

const RESIZER: MediaIslandPayload = {
	kind: "image-resize",
	props: { image: { src: "/images/email/welcome.png", alt: "The welcome email" }, width: 480, height: 360, aspectRatio: 4 / 3 },
};

/** A `ResizeObserver` that records what it watches and whether it was let go. */
class RecordingResizeObserver {
	public static readonly instances: RecordingResizeObserver[] = [];
	public readonly observed: Element[] = [];
	public disconnected = false;

	public constructor() {
		RecordingResizeObserver.instances.push(this);
	}

	public observe(target: Element): void {
		this.observed.push(target);
	}

	public disconnect(): void {
		this.disconnected = true;
	}
}

describe("docsMediaIslandElement: the resizable image", () => {
	let column: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
		vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
		RecordingResizeObserver.instances.length = 0;
		column = document.createElement("div");
		document.body.append(column);
		root = createRoot(column);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		column.remove();
	});

	function frameWidth(): string {
		return column.querySelector<HTMLElement>("[style*='width']")?.style.width ?? "";
	}

	it("fits the image to a column narrower than it, and lets the observer go when it leaves", () => {
		Object.defineProperty(column, "clientWidth", { configurable: true, value: 320 });

		act(() => {
			root.render(docsMediaIslandElement(RESIZER));
		});

		expect(frameWidth()).toBe("320px");
		const [observer] = RecordingResizeObserver.instances;
		expect(observer?.observed).toEqual([column]);

		act(() => {
			root.unmount();
		});
		expect(observer?.disconnected).toBe(true);
	});

	it("keeps the image's own size where the browser has no ResizeObserver", () => {
		Reflect.deleteProperty(globalThis, "ResizeObserver");
		Object.defineProperty(column, "clientWidth", { configurable: true, value: 320 });

		act(() => {
			root.render(docsMediaIslandElement(RESIZER));
		});

		expect(frameWidth()).toBe("480px");
		act(() => {
			root.unmount();
		});
	});

	it("sets no bound from a column too narrow to measure, such as a hidden one", () => {
		Object.defineProperty(column, "clientWidth", { configurable: true, value: 0 });

		act(() => {
			root.render(docsMediaIslandElement({ ...RESIZER, props: { ...RESIZER.props, aspectRatio: null } }));
		});

		expect(frameWidth()).toBe("480px");
		act(() => {
			root.unmount();
		});
	});
});
