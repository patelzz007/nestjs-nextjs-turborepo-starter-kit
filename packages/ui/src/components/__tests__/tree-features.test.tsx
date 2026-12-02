// @vitest-environment jsdom
// The tree with headless-tree's drag-and-drop and search features on: items report whether they are a drop target or
// a search match, and the drag line reads its position from the tree. A label given its item names it without an
// enclosing TreeItem's facts, and a collapsed folder shows the plus icon. A part outside a tree is a usage error.
import { dragAndDropFeature, hotkeysCoreFeature, searchFeature, selectionFeature, syncDataLoaderFeature } from "@headless-tree/core";
import { useTree } from "@headless-tree/react";
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Tree, TreeDragLine, TreeItem, TreeItemLabel } from "../tree";

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

interface Node {
	readonly name: string;
	readonly children: readonly string[];
}

const NODES: ReadonlyMap<string, Node> = new Map<string, Node>([
	["root", { name: "Root", children: ["fruit", "nuts"] }],
	["fruit", { name: "Fruit", children: ["apple"] }],
	["apple", { name: "Apple", children: [] }],
	["nuts", { name: "Nuts", children: [] }],
]);

const MISSING: Node = { name: "", children: [] };

function Fixture(): React.JSX.Element {
	const tree = useTree<Node>({
		rootItemId: "root",
		getItemName: (item) => item.getItemData().name,
		isItemFolder: (item) => item.getItemData().children.length > 0,
		dataLoader: {
			getItem: (itemId) => NODES.get(itemId) ?? MISSING,
			getChildren: (itemId) => [...(NODES.get(itemId)?.children ?? [])],
		},
		features: [syncDataLoaderFeature, selectionFeature, hotkeysCoreFeature, dragAndDropFeature, searchFeature],
	});

	return (
		<Tree tree={tree} toggleIconType="plus-minus" aria-label="Pantry">
			{tree.getItems().map((item) => (
				<TreeItem key={item.getId()} item={item}>
					<TreeItemLabel item={item} />
				</TreeItem>
			))}
			<TreeDragLine data-testid="drag-line" />
		</Tree>
	);
}

describe("Tree with drag-and-drop and search", () => {
	it("reports drop targets and search matches, and draws the drag line from the tree", (): void => {
		render(<Fixture />);
		const fruit = screen.getByRole("treeitem", { name: "Fruit" });
		expect(fruit.getAttribute("data-drag-target")).toBe("false");
		expect(fruit.getAttribute("data-search-match")).toBe("false");
		expect(fruit.querySelector("svg.lucide-plus")).not.toBeNull();
		expect(screen.getByTestId("drag-line")).toBeTruthy();
	});

	it("refuses a part outside a tree", (): void => {
		vi.spyOn(console, "error").mockImplementation((): void => undefined);
		expect((): void => {
			render(<TreeDragLine />);
		}).toThrow("Tree parts must be used within a Tree");
	});
});
