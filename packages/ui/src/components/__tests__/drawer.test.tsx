// @vitest-environment jsdom
// The drawer. Open, it draws its parts (header, title, description, footer, close) on the axis of its swipe direction,
// with a grab handle when asked and snap points marked; a non-modal drawer draws no backdrop. The close button closes
// it. Its parts outside a drawer refuse to render.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "../drawer";

beforeEach((): void => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			public observe(): void {
				return;
			}
			public unobserve(): void {
				return;
			}
			public disconnect(): void {
				return;
			}
		},
	);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

type Direction = "up" | "down" | "left" | "right";

interface SheetProps {
	readonly direction: Direction;
	readonly modal?: boolean;
	readonly snap?: boolean;
	readonly onOpenChange?: (open: boolean) => void;
}

function Sheet({ direction, modal = true, snap = false, onOpenChange }: SheetProps): React.JSX.Element {
	return (
		<Drawer defaultOpen swipeDirection={direction} modal={modal} showSwipeHandle onOpenChange={onOpenChange} {...(snap ? { snapPoints: [0.5, 1] } : {})}>
			<DrawerContent>
				<DrawerHeader>
					<DrawerTitle>Filters</DrawerTitle>
					<DrawerDescription>Narrow the list</DrawerDescription>
				</DrawerHeader>
				<DrawerFooter>
					<DrawerClose>Done</DrawerClose>
				</DrawerFooter>
			</DrawerContent>
		</Drawer>
	);
}

function popup(): HTMLElement {
	const element = document.querySelector<HTMLElement>("[data-slot=drawer-popup]");
	if (element === null) {
		throw new Error("the drawer is closed");
	}
	return element;
}

describe("Drawer", () => {
	it.each<[Direction, "x" | "y"]>([
		["down", "y"],
		["up", "y"],
		["left", "x"],
		["right", "x"],
	])("lays out its parts for a %s swipe on the %s axis", (direction: Direction, axis: "x" | "y"): void => {
		render(<Sheet direction={direction} snap={direction === "down"} />);
		expect(popup().dataset.swipeAxis).toBe(axis);
		expect(popup().querySelector("[data-slot=drawer-swipe-handle]")).not.toBeNull();
		expect(screen.getByText("Filters").dataset.slot).toBe("drawer-title");
		expect(screen.getByText("Narrow the list").dataset.slot).toBe("drawer-description");
		expect(document.querySelector("[data-slot=drawer-header]")).not.toBeNull();
	});

	it("draws no backdrop when not modal, marks snap points, and closes from its close button", (): void => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		render(<Sheet direction="down" modal={false} snap onOpenChange={onOpenChange} />);
		expect(document.querySelector("[data-slot=drawer-overlay]")).toBeNull();
		expect(popup().hasAttribute("data-snap-points")).toBe(true);
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Done" }));
		});
		expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
	});

	it("refuses its content outside a drawer", (): void => {
		vi.spyOn(console, "error").mockImplementation((): void => undefined);
		expect((): void => {
			render(<DrawerContent>Loose</DrawerContent>);
		}).toThrow("useDrawer must be used within a Drawer.");
	});
});
