// @vitest-environment node
// The index walks over a tree that lists one node under two parents (a data mistake findCascaderDataIssues reports):
// every walk visits that node once, the merged index keeps it once, and a subtree collects it once. An index with no
// roots merges to no rows.
import { describe, expect, it } from "vitest";

import { buildCascaderIndex, collapseCascaderPath, collectCascaderSubtree, getCascaderListedValues, mergeCascaderIndex } from "../cascader-lib";
import type { CascaderNode } from "../cascader-types";

/** "shared" sits under both Left and Right. */
const TWICE: readonly CascaderNode[] = [
	{ value: "left", label: "Left", children: [{ value: "shared", label: "Shared", children: [{ value: "deep", label: "Deep" }] }] },
	{ value: "right", label: "Right", children: [{ value: "shared", label: "Shared", children: [{ value: "deep", label: "Deep" }] }] },
];

describe("index walks over a node listed twice", (): void => {
	it("lists it once, merges it once, and collects it once in a subtree", (): void => {
		const index = buildCascaderIndex(TWICE);

		expect([...getCascaderListedValues(index)].filter((value: string): boolean => value === "shared")).toHaveLength(1);

		const merged = mergeCascaderIndex(index, new Map([["deep", [{ value: "leaf", label: "Leaf" }]]]));
		expect(merged.all.filter((node: CascaderNode): boolean => node.value === "shared")).toHaveLength(1);

		expect(collectCascaderSubtree(index, "shared").map((node: CascaderNode): string => node.value)).toEqual(["shared", "deep"]);
	});

	it("walks a node two loaded levels both list once, and a subtree whose parents loop once round", (): void => {
		const index = buildCascaderIndex(TWICE);
		const doubled = mergeCascaderIndex(
			index,
			new Map([
				["left", [{ value: "dup", label: "Dup" }]],
				["right", [{ value: "dup", label: "Dup" }]],
			]),
		);
		expect(doubled.all.filter((node: CascaderNode): boolean => node.value === "dup")).toHaveLength(1);
		expect([...getCascaderListedValues(doubled)].filter((value: string): boolean => value === "dup")).toHaveLength(1);

		// "a" and "b" name each other as parent: a loop no root reaches.
		const looped = buildCascaderIndex(
			[
				{ value: "a", label: "A", parent: "b" },
				{ value: "b", label: "B", parent: "a" },
			],
			(node: CascaderNode & { readonly parent?: string }): string | undefined => node.parent,
		);
		expect(collectCascaderSubtree(looped, "a").map((node: CascaderNode): string => node.value)).toEqual(["a", "b"]);
	});

	it("merges an index with no roots to no rows", (): void => {
		const merged = mergeCascaderIndex(buildCascaderIndex([]), new Map([["ghost", [{ value: "orphan", label: "Orphan" }]]]));

		expect(merged.roots).toEqual([]);
	});

	it("hides the middle of a long path, keeping the root and the tail", (): void => {
		const path: CascaderNode[] = ["a", "b", "c", "d"].map((value: string): CascaderNode => ({ value, label: value.toUpperCase() }));

		expect(collapseCascaderPath(path, { maxSegments: 3 }).map((segment) => segment.type)).toEqual(["node", "ellipsis", "node", "node"]);
	});
});
