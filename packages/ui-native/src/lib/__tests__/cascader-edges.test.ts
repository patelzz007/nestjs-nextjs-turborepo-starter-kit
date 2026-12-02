import {
	buildCascaderIndex,
	cascaderCheckStateOf,
	cascaderPathOf,
	CASCADER_ROOT,
	formatCascaderPath,
	searchCascader,
	toggleCascaderValue,
	type CascaderNode,
} from "../cascader";

const LEAF: CascaderNode = { value: "oslo", label: "Oslo" };
const TREE: readonly CascaderNode[] = [{ value: "no", label: "Norway", children: [LEAF] }];

describe("cascader at its edges", () => {
	it("indexes an empty tree with no roots", () => {
		expect(buildCascaderIndex([]).roots).toStrictEqual([]);
	});

	it("has no path for no value", () => {
		const index = buildCascaderIndex(TREE);

		expect(cascaderPathOf(index, null)).toStrictEqual([]);
		expect(cascaderPathOf(index, CASCADER_ROOT)).toStrictEqual([]);
	});

	it("ticks a leaf by itself", () => {
		const index = buildCascaderIndex(TREE);

		expect(cascaderCheckStateOf(index, LEAF, ["oslo"])).toBe("checked");
		expect(cascaderCheckStateOf(index, LEAF, [])).toBe("none");
	});

	it("adds a value only while under the most allowed", () => {
		expect(toggleCascaderValue(["oslo"], "bergen", 1)).toStrictEqual(["oslo"]);
		expect(toggleCascaderValue(["oslo"], "bergen", 2)).toStrictEqual(["oslo", "bergen"]);
	});

	it("finds nothing on the level under a leaf", () => {
		expect(searchCascader(buildCascaderIndex(TREE), "o", "level", "oslo")).toStrictEqual([]);
	});

	it("writes an empty path as nothing, even by its leaf", () => {
		expect(formatCascaderPath([], { separator: " / ", display: "leaf", collapse: "none", maxSegments: 3 })).toBe("");
	});
});
