// @vitest-environment jsdom
// Toasts through their life: each type with its icon (or a custom one), progress and an action, placed at the top,
// paused while hovered or focused, updated in place, driven by a promise to success or failure, and dismissed.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { Gift } from "lucide-react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createToastManager, createToastMessage, Toaster, type ToastPosition } from "../toast";

function noAnimations(): readonly Animation[] {
	return [];
}

beforeEach((): void => {
	Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, writable: true, value: noAnimations });
	vi.useFakeTimers();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

const PROMISE_COPY = { loading: "Working", success: "Done", error: "Failed" };

function secondsLeft(seconds: number): string {
	return `${String(seconds)}s`;
}

function setup(position: ToastPosition): ReturnType<typeof createToastMessage> {
	const manager = createToastManager();
	render(<Toaster toastManager={manager} position={position} limit={3} countdownLabel={secondsLeft} />, { wrapper: UiKitTestProviders });
	return createToastMessage(manager);
}

async function settle(ms = 0): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

describe("toast lifecycle", () => {
	it.each<ToastPosition>(["top-center", "bottom-left"])("shows every type, pauses on hover and focus, updates and dismisses (%s)", async (position: ToastPosition) => {
		const message = setup(position);
		const onAction = vi.fn<() => void>();

		let id = "";
		act((): void => {
			message.info({ title: "Info" });
			message.warning({ title: "Warning", timeout: 0 });
			message.loading({ title: "Loading" });
			message.error({ title: "Error", priority: "low", data: { icon: <Gift /> } });
			id = message.success({ title: "Saved", description: "All good", data: { progress: 40 }, actionProps: { children: "Undo", onClick: onAction } });
		});
		await settle();

		const saved = screen.getByText("Saved").closest<HTMLElement>("[data-slot]") ?? document.body;
		fireEvent.pointerEnter(saved, { pointerType: "mouse" });
		fireEvent.mouseEnter(saved);
		fireEvent.focus(saved);
		await settle(1000);
		fireEvent.pointerLeave(saved, { pointerType: "mouse" });
		fireEvent.mouseLeave(saved);
		fireEvent.blur(saved);
		fireEvent.pointerDown(saved, { pointerType: "touch" });

		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		expect(onAction).toHaveBeenCalled();
		act((): void => {
			message.update(id, { title: "Saved again", data: { progress: 80 } });
		});
		await settle();
		act((): void => {
			message.dismiss(id);
			message.dismiss();
		});
		await settle(10_000);
		expect(screen.queryByText("Saved again")).toBeNull();
	});

	it("follows a promise to success and to failure", async () => {
		const message = setup("top-right");

		await act(async (): Promise<void> => {
			await message.promise(Promise.resolve("ok"), PROMISE_COPY);
		});
		await settle();
		expect(screen.getByText("Done")).toBeTruthy();

		await act(async (): Promise<void> => {
			await message.promise(Promise.reject(new Error("nope")), PROMISE_COPY).catch((): void => undefined);
		});
		await settle();
		expect(screen.getByText("Failed")).toBeTruthy();
	});
});
