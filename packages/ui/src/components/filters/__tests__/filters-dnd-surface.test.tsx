// @vitest-environment jsdom
// The row drag over a whole surface. A drop zone inside a group card lights the card too, and moving on clears it; a
// zone or row with no parent is never a target, and one with no index reads as the first slot; dragging a group
// leaves out everything inside it; a nested row counts its depth. A grip outside any row, or with no panel, starts
// nothing; a row with no parent has no origin, so even its own slot is a real drop. Alt before the drag activates
// changes nothing to re-test; a click long after a drop is not swallowed; and a screen reporting no pixel ratio
// still places the carry.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { cancelActiveFilterDrags, FILTER_DND_ACTIVATION, useFilterRowDrag, type FilterDropDetails } from "../filters-dnd";

type OnDrop = (nodeId: string, details: FilterDropDetails) => void;

const ROW_PX = 20;
const GROUP_TOP = 30;
const GROUP_PX = 60;
const NESTED_TOP = 40;
const GROUP_ZONE_TOP = 65;
const GROUP_ZONE_PX = 15;
const ROOT_ZONE_TOP = 130;
const ORPHAN_TOP = 160;
const BESIDE = 10;
const BELOW_THRESHOLD = FILTER_DND_ACTIVATION.moveDistancePx - 1;
/** Well past the trailing-click window. */
const LONG_AFTER_MS = FILTER_DND_ACTIVATION.trailingClickWindowMs * 10;

interface HarnessProps {
	readonly onDrop: OnDrop;
	readonly noRoot?: boolean;
}

function rect(top: number, height: number): DOMRect {
	return DOMRect.fromRect({ x: 0, y: top, width: 200, height });
}

function SurfaceHarness({ onDrop, noRoot = false }: HarnessProps): React.JSX.Element {
	const rootRef = React.useRef<HTMLDivElement | null>(null);
	const getRoot = React.useCallback((): HTMLDivElement | null => (noRoot ? null : rootRef.current), [noRoot]);
	const drag = useFilterRowDrag({ root: getRoot, onDrop });
	return (
		<>
			<div ref={rootRef}>
				<div data-testid="row-a" data-slot="filter-row" data-node-id="a" data-parent-id="root" data-index="0">
					<button type="button" onPointerDown={drag("a").onPointerDown}>
						grip a
					</button>
				</div>
				<div data-testid="row-g" data-slot="filter-row" data-node-id="g" data-parent-id="root" data-index="1">
					<button type="button" onPointerDown={drag("g").onPointerDown}>
						grip g
					</button>
					<div data-testid="card" data-slot="filter-group">
						<div data-testid="row-c" data-slot="filter-row" data-node-id="c" data-parent-id="g">
							<button type="button" onPointerDown={drag("c").onPointerDown}>
								grip c
							</button>
						</div>
						<div data-testid="group-zone" data-drop-parent="g" data-drop-index="1" />
					</div>
				</div>
				<div data-testid="row-orphan" data-slot="filter-row" data-node-id="orphan" data-parent-id="">
					<button type="button" onPointerDown={drag("orphan").onPointerDown}>
						grip orphan
					</button>
				</div>
				<div data-slot="filter-row" data-node-id="bare">
					<button type="button" onPointerDown={drag("bare").onPointerDown}>
						grip bare
					</button>
				</div>
				<div data-testid="root-zone" data-drop-parent="root" data-drop-index="3" />
				<div data-drop-parent="root" />
				<div data-drop-parent="" />
			</div>
			<button type="button" onPointerDown={drag("loose").onPointerDown}>
				grip loose
			</button>
		</>
	);
}

function layOut(): void {
	const boxes: readonly (readonly [string, DOMRect])[] = [
		["row-a", rect(0, ROW_PX)],
		["row-g", rect(GROUP_TOP, GROUP_PX)],
		["row-c", rect(NESTED_TOP, ROW_PX)],
		["group-zone", rect(GROUP_ZONE_TOP, GROUP_ZONE_PX)],
		["root-zone", rect(ROOT_ZONE_TOP, ROW_PX)],
		["row-orphan", rect(ORPHAN_TOP, ROW_PX)],
	];
	for (const [testId, box] of boxes) {
		vi.spyOn(screen.getByTestId(testId), "getBoundingClientRect").mockReturnValue(box);
	}
}

function press(name: string): void {
	fireEvent.pointerDown(screen.getByRole("button", { name }), { pointerId: 1, button: 0, clientX: BESIDE, clientY: 1, pointerType: "mouse" });
}

function pointer(type: string, clientY: number): void {
	window.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: BESIDE, clientY }));
}

afterEach((): void => {
	cancelActiveFilterDrags();
	cleanup();
	vi.restoreAllMocks();
});

describe("a drag over zones, cards and nested rows", () => {
	it("lights a group zone's card, clears it on moving on, and drops into the root zone", (): void => {
		const onDrop = vi.fn<OnDrop>();
		render(<SurfaceHarness onDrop={onDrop} />);
		layOut();

		act((): void => {
			press("grip a");
			pointer("pointermove", GROUP_ZONE_TOP + 1);
		});
		expect(screen.getByTestId("group-zone").dataset.dropInto).toBe("");
		expect(screen.getByTestId("card").dataset.dropInto).toBe("");

		act((): void => {
			pointer("pointermove", ROOT_ZONE_TOP + 1);
		});
		expect(screen.getByTestId("card").dataset.dropInto).toBeUndefined();
		expect(screen.getByTestId("root-zone").dataset.dropInto).toBe("");

		act((): void => {
			pointer("pointerup", ROOT_ZONE_TOP + 1);
		});
		expect(onDrop).toHaveBeenCalledWith("a", { parentId: "root", index: 3, copy: false });
	});

	it("leaves a dragged group's own rows and zones out of the surface", (): void => {
		const onDrop = vi.fn<OnDrop>();
		render(<SurfaceHarness onDrop={onDrop} />);
		layOut();
		// Captured first: the carry is a clone of the group, test ids included.
		const zone = screen.getByTestId("group-zone");
		const nested = screen.getByTestId("row-c");

		act((): void => {
			press("grip g");
			pointer("pointermove", GROUP_ZONE_TOP + 1);
		});

		expect(zone.dataset.dropInto).toBeUndefined();
		expect(nested.dataset.dropEdge).toBeUndefined();
	});
});

describe("gestures that start nothing, or start without an origin", () => {
	it("starts nothing from a grip outside any row, or with no panel", (): void => {
		const onDrop = vi.fn<OnDrop>();
		const { rerender } = render(<SurfaceHarness onDrop={onDrop} />);
		act((): void => {
			press("grip loose");
			pointer("pointermove", ROOT_ZONE_TOP);
			pointer("pointerup", ROOT_ZONE_TOP);
		});
		rerender(<SurfaceHarness onDrop={onDrop} noRoot />);
		act((): void => {
			press("grip a");
			pointer("pointermove", ROOT_ZONE_TOP);
			pointer("pointerup", ROOT_ZONE_TOP);
		});

		expect(document.querySelector('[data-slot="filters-drag-carry"]')).toBeNull();
		expect(onDrop).not.toHaveBeenCalled();
	});

	it("treats a parentless row's drop as real, wherever it lands", (): void => {
		const onDrop = vi.fn<OnDrop>();
		render(<SurfaceHarness onDrop={onDrop} />);
		layOut();
		for (const name of ["grip orphan", "grip bare"]) {
			act((): void => {
				press(name);
				pointer("pointermove", ROOT_ZONE_TOP + 1);
				pointer("pointerup", ROOT_ZONE_TOP + 1);
			});
		}

		expect(onDrop).toHaveBeenCalledWith("orphan", { parentId: "root", index: 3, copy: false });
		expect(onDrop).toHaveBeenCalledWith("bare", { parentId: "root", index: 3, copy: false });
	});

	it("reads a row with a parent but no index as the first slot of that parent", (): void => {
		const onDrop = vi.fn<OnDrop>();
		render(<SurfaceHarness onDrop={onDrop} />);
		layOut();
		act((): void => {
			press("grip c");
			pointer("pointermove", ROOT_ZONE_TOP + 1);
			pointer("pointerup", ROOT_ZONE_TOP + 1);
		});

		expect(onDrop).toHaveBeenCalledWith("c", { parentId: "root", index: 3, copy: false });
	});

	it("re-tests nothing when Alt arrives before the drag activates", (): void => {
		const onDrop = vi.fn<OnDrop>();
		render(<SurfaceHarness onDrop={onDrop} />);
		layOut();
		act((): void => {
			press("grip a");
			pointer("pointermove", 1 + BELOW_THRESHOLD);
			window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt" }));
		});

		expect(screen.getByTestId("row-a").dataset.dragging).toBeUndefined();
		expect(document.querySelector('[data-slot="filters-drag-carry"]')).toBeNull();
	});
});

describe("after and around a drop", () => {
	it("lets a click long after the drop through", (): void => {
		const onDrop = vi.fn<OnDrop>();
		const onClick = vi.fn<() => void>();
		render(<SurfaceHarness onDrop={onDrop} />);
		layOut();
		act((): void => {
			press("grip a");
			pointer("pointermove", ROOT_ZONE_TOP + 1);
			pointer("pointerup", ROOT_ZONE_TOP + 1);
		});
		const now = performance.now();
		vi.spyOn(performance, "now").mockReturnValue(now + LONG_AFTER_MS);
		const loose = screen.getByRole("button", { name: "grip loose" });
		loose.addEventListener("click", onClick);

		act((): void => {
			fireEvent.click(loose);
		});

		expect(onClick).toHaveBeenCalledTimes(1);
	});

	it("places the carry on whole pixels when the screen reports no pixel ratio", (): void => {
		const original = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
		Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 0 });
		try {
			render(<SurfaceHarness onDrop={vi.fn<OnDrop>()} />);
			layOut();
			act((): void => {
				press("grip a");
				pointer("pointermove", ROOT_ZONE_TOP + 1);
			});

			const carry = document.querySelector<HTMLElement>('[data-slot="filters-drag-carry"]');
			expect(carry?.style.transform).toMatch(/^translate3d\(-?\d+px, -?\d+px, 0(?:px)?\)$/u);
		} finally {
			if (original !== undefined) {
				Object.defineProperty(window, "devicePixelRatio", original);
			}
		}
	});
});
