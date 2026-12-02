// @vitest-environment jsdom
// Kanban drags beyond a same-column reorder: an item carried into the next column (keyboard and mouse), a column
// moved past its neighbour, a cancelled drag that restores the board or keeps its preview, a drag handed to `onMove`,
// an item dropped over nothing, and the overlay drawing what is dragged.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	Kanban,
	KanbanBoard,
	KanbanColumn,
	KanbanColumnContent,
	KanbanColumnHandle,
	KanbanItem,
	KanbanItemHandle,
	KanbanOverlay,
	type KanbanMoveEvent,
	type KanbanOverlayRenderParams,
	type KanbanRootProps,
	type KanbanValue,
} from "../kanban";

interface Card {
	readonly id: string;
	readonly title: string;
}

const BOARD: KanbanValue<Card> = {
	todo: [
		{ id: "t1", title: "Write spec" },
		{ id: "t2", title: "Review" },
	],
	doing: [{ id: "d1", title: "Build" }],
	done: [],
};
const COLUMN_ORDER: readonly string[] = Object.keys(BOARD);
const COLUMN_STRIDE = 300;
const COLUMN_WIDTH = 200;
const COLUMN_HEIGHT = 400;
const ROW_HEIGHT = 40;
const HEADER_HEIGHT = 40;

function getCardId(card: Card): string {
	return card.id;
}

function noop(): void {
	// a handler the test does not observe
}

function overlayContent({ value, variant }: KanbanOverlayRenderParams): React.ReactNode {
	return <span>{`Dragging ${variant} ${String(value)}`}</span>;
}

/** A copy of the dragged column or item, built from the board's own parts. */
function overlayCopy({ value, variant }: KanbanOverlayRenderParams): React.ReactNode {
	if (variant === "column") {
		return (
			<KanbanColumn value={String(value)}>
				<KanbanColumnHandle>{String(value)}</KanbanColumnHandle>
			</KanbanColumn>
		);
	}
	return (
		<KanbanItem value={String(value)}>
			<KanbanItemHandle>{String(value)}</KanbanItemHandle>
		</KanbanItem>
	);
}

/** Columns side by side, each card stacked under its column's header. */
function stubBoardLayout(): void {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: HTMLElement): DOMRect {
		const column = this.closest<HTMLElement>("[data-slot=kanban-column]");
		const columnIndex = Math.max(COLUMN_ORDER.indexOf(column?.dataset.value ?? ""), 0);
		const left = columnIndex * COLUMN_STRIDE;
		const item = this.closest<HTMLElement>("[data-slot=kanban-item]");
		if (item === null) {
			return new DOMRect(left, 0, COLUMN_WIDTH, COLUMN_HEIGHT);
		}
		const cards = BOARD[column?.dataset.value ?? ""] ?? [];
		const row = Math.max(
			cards.findIndex((card) => card.id === item.dataset.value),
			0,
		);
		return new DOMRect(left, HEADER_HEIGHT + row * ROW_HEIGHT, COLUMN_WIDTH, ROW_HEIGHT);
	});
}

function Board(props: Partial<KanbanRootProps<Card>>): React.JSX.Element {
	return (
		<Kanban<Card> value={BOARD} onValueChange={noop} getItemValue={getCardId} {...props}>
			<KanbanBoard>
				{Object.entries(BOARD).map(([columnId, cards]): React.JSX.Element => (
					<KanbanColumn key={columnId} value={columnId}>
						<KanbanColumnHandle aria-label={`Move column ${columnId}`}>{columnId}</KanbanColumnHandle>
						<KanbanColumnContent value={columnId}>
							{cards.map((card): React.JSX.Element => (
								<KanbanItem key={card.id} value={card.id}>
									<KanbanItemHandle aria-label={`Drag ${card.title}`}>{card.title}</KanbanItemHandle>
								</KanbanItem>
							))}
						</KanbanColumnContent>
					</KanbanColumn>
				))}
			</KanbanBoard>
			<KanbanOverlay>{overlayContent}</KanbanOverlay>
		</Kanban>
	);
}

async function flushTasks(): Promise<void> {
	await act(async (): Promise<void> => {
		await new Promise<void>((resolve): void => {
			setTimeout(resolve, 0);
		});
	});
}

async function press(target: Document | HTMLElement, key: string, code: string): Promise<void> {
	fireEvent.keyDown(target, { key, code });
	await flushTasks();
}

/** Pick up with Space, press each arrow, then finish with `end` (Space drops, Escape cancels). */
async function keyboardDrag(handleLabel: string, arrows: readonly string[], end: "drop" | "cancel"): Promise<void> {
	await press(screen.getByLabelText(handleLabel), " ", "Space");
	for (const arrow of arrows) {
		await press(document, arrow, arrow);
	}
	if (end === "drop") {
		await press(document, " ", "Space");
	} else {
		await press(document, "Escape", "Escape");
	}
}

beforeEach((): void => {
	stubBoardLayout();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("Kanban drags", () => {
	it("carries an item into the next column with the keyboard, showing it in the overlay", async () => {
		const onValueChange = vi.fn<(value: KanbanValue<Card>) => void>();
		const onValueCommit = vi.fn<() => void>();
		render(<Board onValueChange={onValueChange} onValueCommit={onValueCommit} />, { wrapper: UiKitTestProviders });

		await press(screen.getByLabelText("Drag Write spec"), " ", "Space");
		expect(screen.getByText("Dragging item t1")).toBeTruthy();
		await press(document, "ArrowRight", "ArrowRight");
		await press(document, " ", "Space");

		expect(onValueChange).toHaveBeenCalled();
	});

	it("moves a column past its neighbour and commits the reorder", async () => {
		const onValueChange = vi.fn<(value: KanbanValue<Card>) => void>();
		const onValueCommit = vi.fn<() => void>();
		render(<Board onValueChange={onValueChange} onValueCommit={onValueCommit} />, { wrapper: UiKitTestProviders });

		await press(screen.getByLabelText("Move column todo"), " ", "Space");
		expect(screen.getByText("Dragging column todo")).toBeTruthy();
		await press(document, "ArrowRight", "ArrowRight");
		await press(document, " ", "Space");

		expect(Object.keys(onValueChange.mock.lastCall?.at(0) ?? {})).toEqual(["doing", "todo", "done"]);
		expect(onValueCommit).toHaveBeenCalledTimes(1);
	});

	it("drops a column back where it was without committing", async () => {
		const onValueCommit = vi.fn<() => void>();
		render(<Board onValueCommit={onValueCommit} />, { wrapper: UiKitTestProviders });

		await keyboardDrag("Move column todo", [], "drop");

		expect(onValueCommit).not.toHaveBeenCalled();
	});

	it.each([true, false])("cancels a drag with Escape (restore on cancel: %s)", async (restoreOnCancel: boolean) => {
		const onValueChange = vi.fn<(value: KanbanValue<Card>) => void>();
		const onDragCancel = vi.fn<() => void>();
		render(<Board onValueChange={onValueChange} onValueCommit={noop} restoreOnCancel={restoreOnCancel} onDragCancel={onDragCancel} />, {
			wrapper: UiKitTestProviders,
		});

		await keyboardDrag("Drag Write spec", ["ArrowRight"], "cancel");

		expect(onDragCancel).toHaveBeenCalledTimes(1);
		if (restoreOnCancel) {
			expect(onValueChange.mock.lastCall?.at(0)).toBe(BOARD);
		}
	});

	it("hands item moves to onMove, within a column and into another", async () => {
		const onMove = vi.fn<(event: KanbanMoveEvent) => void>();
		const onValueChange = vi.fn<(value: KanbanValue<Card>) => void>();
		render(<Board onMove={onMove} onValueChange={onValueChange} onDragCancel={noop} restoreOnCancel />, { wrapper: UiKitTestProviders });

		await keyboardDrag("Drag Write spec", ["ArrowDown"], "drop");
		await keyboardDrag("Drag Write spec", ["ArrowRight"], "drop");
		await keyboardDrag("Drag Build", ["ArrowRight"], "cancel");

		expect(onMove).toHaveBeenCalled();
		expect(onMove.mock.calls.every((call) => call.at(0)?.activeContainer !== undefined)).toBe(true);
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("draws static copies of the dragged column or item in the overlay", async () => {
		render(
			<Kanban<Card> value={BOARD} onValueChange={noop} getItemValue={getCardId}>
				<KanbanBoard>
					<KanbanColumn value="todo">
						<KanbanColumnHandle aria-label="Move column todo">todo</KanbanColumnHandle>
						<KanbanColumnContent value="todo">
							<KanbanItem value="t1">
								<KanbanItemHandle aria-label="Drag Write spec">Write spec</KanbanItemHandle>
							</KanbanItem>
						</KanbanColumnContent>
					</KanbanColumn>
				</KanbanBoard>
				<KanbanOverlay>{overlayCopy}</KanbanOverlay>
			</Kanban>,
			{ wrapper: UiKitTestProviders },
		);

		await keyboardDrag("Move column todo", [], "cancel");
		await press(screen.getByLabelText("Drag Write spec"), " ", "Space");

		expect(document.querySelectorAll("[data-slot=kanban-item][data-value=t1]").length).toBeGreaterThan(1);
		await press(document, "Escape", "Escape");
	});

	it("warns about an item id used twice", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(noop);
		const twice: KanbanValue<Card> = { todo: [{ id: "t1", title: "A" }], doing: [{ id: "t1", title: "B" }] };
		render(
			<Kanban<Card> value={twice} onValueChange={noop} getItemValue={getCardId}>
				<KanbanBoard />
			</Kanban>,
			{ wrapper: UiKitTestProviders },
		);

		expect(warn).toHaveBeenCalledWith(expect.stringContaining('Duplicate item id "t1"'));
	});

	it("drags an item with the mouse across columns and into empty space", async () => {
		const onValueChange = vi.fn<(value: KanbanValue<Card>) => void>();
		const onDragEnd = vi.fn<() => void>();
		render(<Board onValueChange={onValueChange} onValueCommit={noop} onDragEnd={onDragEnd} />, { wrapper: UiKitTestProviders });
		const handle = screen.getByLabelText("Drag Write spec");

		fireEvent.mouseDown(handle, { button: 0, clientX: 10, clientY: 50 });
		fireEvent.mouseMove(document, { clientX: 40, clientY: 50 });
		await flushTasks();
		fireEvent.mouseMove(document, { clientX: COLUMN_STRIDE + 50, clientY: 300 });
		await flushTasks();
		fireEvent.mouseMove(document, { clientX: COLUMN_STRIDE * 2 + 50, clientY: 50 });
		await flushTasks();
		fireEvent.mouseMove(document, { clientX: 2500, clientY: 2500 });
		await flushTasks();
		fireEvent.mouseUp(document, { clientX: 2500, clientY: 2500 });
		await flushTasks();

		expect(onDragEnd).toHaveBeenCalledTimes(1);
	});
});
