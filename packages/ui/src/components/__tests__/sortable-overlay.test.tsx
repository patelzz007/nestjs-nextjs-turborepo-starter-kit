// @vitest-environment jsdom
// A sortable's custom drag preview and its quieter paths. The overlay draws a render function with the dragged id, or
// plain children, only while something is dragged; the server render has no portal at all. Dropping an item back on
// itself changes nothing. A repeated item id is warned about. Moving off every target is announced as such.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { UniqueIdentifier } from "@dnd-kit/core";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { createDragAndDropAccessibility, Sortable, SortableItem, SortableItemHandle, SortableOverlay } from "../sortable";

const ITEMS: readonly string[] = ["a", "b"];
const LABELS = UI_KIT_LABELS_EN.sortable;
const ROW_HEIGHT = 40;
const ROW_WIDTH = 200;

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

function identity(item: string): string {
	return item;
}

function noop(): void {
	// a handler the test does not observe
}

function preview({ value }: { readonly value: UniqueIdentifier }): React.ReactNode {
	return <span data-testid="preview">{`Moving ${String(value)}`}</span>;
}

function List({
	items = ITEMS,
	overlay,
	onValueChange = noop,
}: {
	readonly items?: readonly string[];
	readonly overlay: React.ReactNode;
	readonly onValueChange?: (value: string[]) => void;
}): React.JSX.Element {
	return (
		<Sortable<string> value={[...items]} onValueChange={onValueChange} getItemValue={identity}>
			{items.map((item: string, index: number): React.JSX.Element => (
				<SortableItem key={`${item}-${String(index)}`} value={item}>
					<SortableItemHandle aria-label={`Drag ${item}`}>{item}</SortableItemHandle>
				</SortableItem>
			))}
			{overlay}
		</Sortable>
	);
}

function stubItemLayout(): void {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: HTMLElement): DOMRect {
		const item = this.closest<HTMLElement>("[data-slot=sortable-item]");
		const index = item === null ? 0 : ITEMS.indexOf(item.dataset.value ?? "");
		return new DOMRect(0, Math.max(index, 0) * ROW_HEIGHT, ROW_WIDTH, ROW_HEIGHT);
	});
}

async function flushTasks(): Promise<void> {
	await act(async (): Promise<void> => {
		await new Promise<void>((resolve): void => {
			setTimeout(resolve, 0);
		});
	});
}

async function press(target: Document | HTMLElement, code: string, key: string): Promise<void> {
	fireEvent.keyDown(target, { code, key });
	await flushTasks();
}

describe("SortableOverlay", () => {
	it("draws the render function with the dragged id while dragging, and a drop on itself changes nothing", async (): Promise<void> => {
		stubItemLayout();
		const onValueChange = vi.fn<(value: string[]) => void>();
		render(<List overlay={<SortableOverlay className="custom-overlay">{preview}</SortableOverlay>} onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });
		expect(screen.queryByTestId("preview")).toBeNull();

		await press(screen.getByLabelText("Drag a"), "Space", " ");
		expect(screen.getByTestId("preview").textContent).toBe("Moving a");
		await press(document, "Space", " ");
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("draws plain children while dragging", async (): Promise<void> => {
		stubItemLayout();
		render(
			<List
				overlay={
					<SortableOverlay>
						<span data-testid="plain">Dragging</span>
					</SortableOverlay>
				}
			/>,
			{ wrapper: UiKitTestProviders },
		);
		await press(screen.getByLabelText("Drag b"), "Space", " ");
		expect(screen.getByTestId("plain")).toBeTruthy();
		await press(document, "Escape", "Escape");
	});

	it("renders no portal on the server", (): void => {
		const html = renderToString(
			<UiKitTestProviders>
				<List overlay={<SortableOverlay>{preview}</SortableOverlay>} />
			</UiKitTestProviders>,
		);
		expect(html).toContain("sortable-item");
		expect(html).not.toContain("Moving");
	});

	it("warns about a repeated item id", (): void => {
		const warn = vi.spyOn(console, "warn").mockImplementation(noop);
		render(<List items={["a", "a"]} overlay={null} />, { wrapper: UiKitTestProviders });
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('Duplicate item id "a"'));
	});
});

describe("drag announcements", () => {
	it("announces moving off every target", (): void => {
		const accessibility = createDragAndDropAccessibility(LABELS, undefined);
		const active = { id: "a", data: { current: undefined }, rect: { current: { initial: null, translated: null } } };
		expect(accessibility.announcements?.onDragOver({ active, over: null })).toBe(LABELS.movedOutside("a"));
	});
});
