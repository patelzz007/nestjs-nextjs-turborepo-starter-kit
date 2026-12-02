// @vitest-environment jsdom
// The command palette shortcut. ⌘K or Ctrl+K opens the palette (and keeps the browser's own binding off it), but
// not while it is open; a plain K, or another chord, is left alone. Unmounting stops listening.
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useCommandPaletteShortcut } from "../app-shell-topbar";

afterEach((): void => {
	cleanup();
});

function press(init: KeyboardEventInit): KeyboardEvent {
	const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
	document.dispatchEvent(event);
	return event;
}

describe("useCommandPaletteShortcut", () => {
	it("opens on ⌘K or Ctrl+K while closed, and only claims the chord while open", (): void => {
		const onOpen = vi.fn<() => void>();
		const { rerender, unmount } = renderHook(
			({ open }: { readonly open: boolean }): void => {
				useCommandPaletteShortcut(open, onOpen);
			},
			{ initialProps: { open: false } },
		);

		expect(press({ key: "k", metaKey: true }).defaultPrevented).toBe(true);
		press({ key: "k", ctrlKey: true });
		expect(onOpen).toHaveBeenCalledTimes(2);

		expect(press({ key: "k" }).defaultPrevented).toBe(false);
		expect(press({ key: "j", metaKey: true }).defaultPrevented).toBe(false);

		rerender({ open: true });
		expect(press({ key: "k", metaKey: true }).defaultPrevented).toBe(true);
		expect(onOpen).toHaveBeenCalledTimes(2);

		unmount();
		press({ key: "k", metaKey: true });
		expect(onOpen).toHaveBeenCalledTimes(2);
	});
});
