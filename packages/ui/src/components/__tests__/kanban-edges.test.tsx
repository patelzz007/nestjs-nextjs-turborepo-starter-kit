// @vitest-environment jsdom
// Kanban at its edges. A production build skips the duplicate-id check. A column's content for an id the board does
// not hold names "(none)" when the board is empty. An item dragged straight off the board (never over anything)
// lands nowhere: the drag ends over nothing, with or without a commit handler. An item the board does not hold (a
// `KanbanItem` whose value is not in `value`) drags without committing or reaching `onMove`. A column reorders with no
// commit handler. With `onMove`, an item
// dropped on another item hands over that item's place.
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
	type KanbanMoveEvent,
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
};
const COLUMN_ORDER: readonly string[] = Object.keys(BOARD);
const COLUMN_STRIDE = 300;
const COLUMN_WIDTH = 200;
const COLUMN_HEIGHT = 400;
const ROW_HEIGHT = 40;
const HEADER_HEIGHT = 40;
/** A point inside the first card. */
const FIRST_CARD = { clientX: 10, clientY: 50 };
/** Far enough to start a mouse drag, still inside the first card. */
const NUDGED = { clientX: 40, clientY: 50 };
/** A point inside the second card of the first column. */
const SECOND_CARD = { clientX: 50, clientY: 100 };
/** Off the board: no column or card is under these points. */
const OFF_BOARD = { clientX: 2500, clientY: 2500 };
const OFF_BOARD_NUDGED = { clientX: 2600, clientY: 2600 };
const FAR_OFF_BOARD = { clientX: 5000, clientY: 5000 };

interface Point {
	readonly clientX: number;
	readonly clientY: number;
}

function getCardId(card: Card): string {
	return card.id;
}

function noop(): void {
	// a handler the test does not observe
}

/** Columns side by side, each card stacked under its column's header; a card the board does not hold sits in row 0. */
function stubBoardLayout(): void {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: HTMLElement): DOMRect {
		const column = this.closest<HTMLElement>("[data-slot=kanban-column]");
		const left = Math.max(COLUMN_ORDER.indexOf(column?.dataset.value ?? ""), 0) * COLUMN_STRIDE;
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
							{columnId === "doing" ? (
								<KanbanItem value="ghost">
									<KanbanItemHandle aria-label="Drag ghost">Ghost</KanbanItemHandle>
								</KanbanItem>
							) : null}
						</KanbanColumnContent>
					</KanbanColumn>
				))}
			</KanbanBoard>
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

/** A mouse drag of the first card, pressed at `start`, moved through each point and released at the last one. */
async function mouseDrag(start: Point, points: readonly Point[]): Promise<void> {
	fireEvent.mouseDown(screen.getByLabelText("Drag Write spec"), { button: 0, ...start });
	for (const point of points) {
		fireEvent.mouseMove(document, point);
		await flushTasks();
	}
	fireEvent.mouseUp(document, points.at(-1) ?? start);
	await flushTasks();
}

beforeEach((): void => {
	stubBoardLayout();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe("Kanban edges", () => {
	it("skips the duplicate-id check in a production build", (): void => {
		vi.stubEnv("NODE_ENV", "production");
		const warn = vi.spyOn(console, "warn").mockImplementation(noop);
		const twice: KanbanValue<Card> = { todo: [{ id: "t1", title: "A" }], doing: [{ id: "t1", title: "B" }] };
		render(
			<Kanban<Card> value={twice} onValueChange={noop} getItemValue={getCardId}>
				<KanbanBoard />
			</Kanban>,
			{ wrapper: UiKitTestProviders },
		);

		expect(warn).not.toHaveBeenCalled();
	});

	it("names no columns when column content is rendered on an empty board", (): void => {
		vi.spyOn(console, "error").mockImplementation(noop);

		expect((): void => {
			render(
				<Kanban<Card> value={{}} onValueChange={noop} getItemValue={getCardId}>
					<KanbanColumnContent value="todo" />
				</Kanban>,
				{ wrapper: UiKitTestProviders },
			);
		}).toThrow('column "todo" was not found in the Kanban value. Available columns: (none).');
	});

	it.each([
		{ label: "without a commit handler", withCommit: false },
		{ label: "with a commit handler", withCommit: true },
	])("ends a drag carried straight off the board over nothing, $label", async ({ withCommit }): Promise<void> => {
		const onDragEnd = vi.fn<(event: { readonly over: object | null }) => void>();
		const onValueCommit = vi.fn<() => void>();
		render(<Board onDragEnd={onDragEnd} {...(withCommit ? { onValueCommit } : {})} />, { wrapper: UiKitTestProviders });

		// Pressed with the pointer already off the board, so no pointer target is ever remembered.
		await mouseDrag(OFF_BOARD, [OFF_BOARD_NUDGED, FAR_OFF_BOARD]);

		expect(onDragEnd.mock.lastCall?.at(0)?.over).toBeNull();
		expect(onValueCommit).not.toHaveBeenCalled();
	});

	it("drags an item the board does not hold without committing it or reaching onMove", async (): Promise<void> => {
		const onValueCommit = vi.fn<() => void>();
		render(<Board onValueCommit={onValueCommit} onDragCancel={noop} />, { wrapper: UiKitTestProviders });
		await press(screen.getByLabelText("Drag ghost"), " ", "Space");
		await press(document, " ", "Space");
		expect(onValueCommit).not.toHaveBeenCalled();
		cleanup();

		const onMove = vi.fn<(event: KanbanMoveEvent) => void>();
		render(<Board onMove={onMove} />, { wrapper: UiKitTestProviders });
		await press(screen.getByLabelText("Drag ghost"), " ", "Space");
		await press(document, " ", "Space");
		expect(onMove).not.toHaveBeenCalled();
	});

	it("reorders a column with no commit handler", async (): Promise<void> => {
		const onValueChange = vi.fn<(value: KanbanValue<Card>) => void>();
		render(<Board onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });

		await press(screen.getByLabelText("Move column todo"), " ", "Space");
		await press(document, "ArrowRight", "ArrowRight");
		await press(document, " ", "Space");

		expect(Object.keys(onValueChange.mock.lastCall?.at(0) ?? {})).toEqual(["doing", "todo"]);
	});

	it("hands onMove the place of the item it was dropped on", async (): Promise<void> => {
		const onMove = vi.fn<(event: KanbanMoveEvent) => void>();
		render(<Board onMove={onMove} />, { wrapper: UiKitTestProviders });

		await mouseDrag(FIRST_CARD, [NUDGED, SECOND_CARD]);

		expect(onMove.mock.lastCall?.at(0)).toMatchObject({ activeContainer: "todo", activeIndex: 0, overContainer: "todo", overIndex: 1 });
	});
});
