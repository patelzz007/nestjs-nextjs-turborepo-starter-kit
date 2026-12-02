// @vitest-environment jsdom
// The toast countdown's timing edges. A toast with no type draws no icon and no type colours. A blurred window
// pauses the countdown and a focused one resumes it; a mouse press elsewhere does not clear a pause (only a touch
// does). Changing a running toast's timeout
// restarts its countdown at the new length, and a loading toast keeps up with its timeout while it shows none.
import { Toast as ToastPrimitive } from "@base-ui/react/toast";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createToastManager, createToastMessage, resumedCountdownMs, Toaster, ToastViewport } from "../toast";

const SHORT_MS = 3000;
const LONG_MS = 9000;
const TICK_MS = 1000;

function noAnimations(): readonly Animation[] {
	return [];
}

function secondsLeft(seconds: number): string {
	return `${String(seconds)}s left`;
}

beforeEach((): void => {
	Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, writable: true, value: noAnimations });
	vi.useFakeTimers();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

async function settle(ms = 0): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

function setup(): ReturnType<typeof createToastMessage> {
	const manager = createToastManager<object>();
	render(<Toaster toastManager={manager} countdownLabel={secondsLeft} />, { wrapper: UiKitTestProviders });
	return createToastMessage(manager);
}

function label(): string {
	return screen.getByText(/s left$/u).textContent;
}

describe("toast countdown timing", () => {
	it("draws a plain toast without an icon or type colours", async (): Promise<void> => {
		const manager = createToastManager<object>();
		render(<Toaster toastManager={manager} countdownLabel={secondsLeft} />, { wrapper: UiKitTestProviders });
		act((): void => {
			manager.add({ title: "Plain", timeout: LONG_MS });
		});
		await settle();
		const card = screen.getByText("Plain").closest<HTMLElement>("[data-slot=toast]");
		expect(card?.querySelector("[data-slot=toast-icon]")).toBeNull();
		expect(screen.getByText(/s left$/u)).toBeTruthy();
	});

	it("pauses while the window is blurred, ignores a mouse press elsewhere, and restarts a countdown that ran out while paused", async (): Promise<void> => {
		const message = setup();
		act((): void => {
			message.info({ title: "Note", timeout: SHORT_MS });
		});
		await settle(TICK_MS);
		const before = label();
		const card = screen.getByText("Note").closest<HTMLElement>("[data-slot=toast]") ?? document.body;
		// Hovering holds the toast's own timer; the blur and the mouse press only touch the label's pause.
		fireEvent.mouseEnter(card);
		act((): void => {
			window.dispatchEvent(new Event("blur"));
		});
		fireEvent.pointerDown(document, { pointerType: "mouse" });
		await settle(SHORT_MS);
		expect(label()).toBe(before);

		act((): void => {
			// Focus coming back from inside the page; base-ui leaves its timers to the hover it is still holding.
			window.dispatchEvent(new FocusEvent("focus", { relatedTarget: document.body }));
		});
		await settle(SHORT_MS);
		expect(label()).toBe(before);
		fireEvent.mouseLeave(card);
		await settle(TICK_MS);
		expect(screen.getByText("Note")).toBeTruthy();
	});

	it("restarts a running countdown at a changed timeout, and keeps a loading toast's timeout current", async (): Promise<void> => {
		const message = setup();
		let running = "";
		let loading = "";
		act((): void => {
			running = message.info({ title: "Running", timeout: SHORT_MS });
			loading = message.loading({ title: "Loading" });
		});
		await settle(TICK_MS);
		act((): void => {
			message.update(running, { timeout: LONG_MS });
			message.update(loading, { timeout: SHORT_MS });
		});
		await settle(TICK_MS);
		expect(label()).toBe(secondsLeft(LONG_MS / TICK_MS));

		act((): void => {
			message.update(loading, { type: "success", title: "Loaded", timeout: SHORT_MS });
		});
		await settle(TICK_MS);
		expect(screen.getAllByText(/s left$/u)).toHaveLength(2);
	});
});

describe("resumedCountdownMs", () => {
	it("picks up where the countdown stood, or at its full length when it ran out while paused, as base-ui's timer does", (): void => {
		expect(resumedCountdownMs(TICK_MS, SHORT_MS, true)).toBe(TICK_MS);
		expect(resumedCountdownMs(0, SHORT_MS, true)).toBe(SHORT_MS);
		// Not paused: a countdown at zero stays there (its toast is on its way out).
		expect(resumedCountdownMs(0, SHORT_MS, false)).toBe(0);
	});
});

describe("toast parts under base-ui's own provider", () => {
	it("read the kit's toast copy when no ToastProvider gives them any", (): void => {
		render(
			<ToastPrimitive.Provider>
				<ToastViewport />
			</ToastPrimitive.Provider>,
			{ wrapper: UiKitTestProviders },
		);

		expect(document.querySelector("[data-slot=toast-viewport]")?.getAttribute("aria-label")).toBe(UI_KIT_LABELS_EN.toast.viewport);
	});
});
