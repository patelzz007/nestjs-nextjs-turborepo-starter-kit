// The tree examples' sample data, walked the way the tree loads it: every id under the root resolves, a leaf has
// no children, and an id that is not in the data is a typo the lookup refuses loudly.
import { describe, expect, it } from "vitest";

import { childrenOf as tree1Children } from "../tree-1";
import { childrenOf as tree2Children } from "../tree-2";
import { childrenOf as tree3Children } from "../tree-3";
import { childrenOf as tree4Children } from "../tree-4";
import { childrenOf as tree5Children } from "../tree-5";
import { childrenOf as tree6Children } from "../tree-6";
import { childrenOf as tree7Children } from "../tree-7";
import { type GuidelineTreeRow, guidelineRowChildren } from "../tree-guideline-sample";

type ChildrenOf = (itemId: string) => string[];

/** Each example's children lookup with the root its tree starts from. */
const TREES: readonly (readonly [string, ChildrenOf, string])[] = [
	["tree-1", tree1Children, "crm"],
	["tree-2", tree2Children, "crm"],
	["tree-3", tree3Children, "crm"],
	["tree-4", tree4Children, "crm"],
	["tree-5", tree5Children, "root"],
	["tree-6", tree6Children, "company"],
	["tree-7", tree7Children, "permissions"],
];

/** Every id under `root`, root included, breadth first. */
function walk(childrenOf: ChildrenOf, root: string): string[] {
	const seen: string[] = [];
	const queue: string[] = [root];
	for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
		seen.push(next);
		queue.push(...childrenOf(next));
	}
	return seen;
}

const GUIDELINE_ROWS: Readonly<Record<string, GuidelineTreeRow>> = {
	root: { name: "Root", children: ["docs"] },
	docs: { name: "Docs" },
};

describe("tree example sample data", () => {
	it.each(TREES)("%s resolves every id under its root, with leaves that have no children", (_name: string, childrenOf: ChildrenOf, root: string) => {
		const ids = walk(childrenOf, root);
		expect(ids.length).toBeGreaterThan(1);
		expect(ids.some((id: string): boolean => childrenOf(id).length === 0)).toBe(true);
	});

	it.each(TREES)("%s refuses an id that is not in its data", (_name: string, childrenOf: ChildrenOf) => {
		expect(() => childrenOf("not-in-the-data")).toThrow(/Unknown tree item: not-in-the-data/u);
	});

	it("walks the guideline sample's rows, and refuses a row that is not there", () => {
		expect(guidelineRowChildren(GUIDELINE_ROWS, "root")).toEqual(["docs"]);
		expect(guidelineRowChildren(GUIDELINE_ROWS, "docs")).toEqual([]);
		expect(() => guidelineRowChildren(GUIDELINE_ROWS, "missing")).toThrow(/Unknown tree row: missing/u);
	});
});
