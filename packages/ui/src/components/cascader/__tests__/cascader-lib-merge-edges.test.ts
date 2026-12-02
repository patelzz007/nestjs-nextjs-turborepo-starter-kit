// @vitest-environment jsdom
// The cascader library's quieter merge, selection and scan paths. A merge with only detached nodes still rebuilds; a
// page repeating a known value keeps the first, a page's nested children fold in under it, and an empty children list
// is a leaf. A link to a value already loaded is ignored, and a link to the root has no parent. A page whose parent
// never arrived stays searchable, and a detached node no page placed is still found by value. A selection skips what
// the rule rejects and a level that loaded without a node; the "child" strategy skips a hidden one. A Tab from outside
// every stop with nothing on that side lets the browser out. The data scan runs without a parent rule, and a parent
// rule answering nothing or an unknown value makes a root.
import { afterEach, describe, expect, it } from "vitest";

import {
	applyCascadeSelection,
	buildCascaderIndex,
	CASCADER_ROOT_KEY,
	findCascaderDataIssues,
	getCascaderCheckedValues,
	getCascaderTabTarget,
	mergeCascaderIndex,
} from "../cascader-lib";
import type { CascaderNodeBase } from "../cascader-types";
import { PRODUCE } from "@workspace/ui/testing/cascader-test-fixtures";

const INDEX = buildCascaderIndex(PRODUCE);
const REMOTE: CascaderNodeBase = { value: "remote", label: "Remote" };
const LOOSE: CascaderNodeBase = { value: "loose", label: "Loose" };

afterEach((): void => {
	document.body.replaceChildren();
});

function values(nodes: readonly CascaderNodeBase[]): string[] {
	return nodes.map((node: CascaderNodeBase): string => node.value);
}

function rejectKale(node: CascaderNodeBase): boolean {
	return node.value !== "kale";
}

describe("mergeCascaderIndex edges", () => {
	it("rebuilds for detached nodes alone and still finds one no page placed", (): void => {
		const merged = mergeCascaderIndex(INDEX, new Map(), new Map([["loose", LOOSE]]));
		expect(merged).not.toBe(INDEX);
		expect(merged.byValue.get("loose")).toBe(LOOSE);
		expect(values(merged.all)).not.toContain("loose");
	});

	it("keeps the first of a repeated value, folds nested children in, and treats an empty list as a leaf", (): void => {
		const page: readonly CascaderNodeBase[] = [
			{ value: "apple", label: "Second apple" },
			{ value: "citrus", label: "Citrus", children: [{ value: "lime", label: "Lime" }] },
			{ value: "bare", label: "Bare", children: [] },
		];
		const merged = mergeCascaderIndex(INDEX, new Map([["fruit", page]]));
		expect(merged.byValue.get("apple")?.label).toBe("Apple");
		expect(merged.parentOf.get("lime")).toBe("citrus");
		expect(merged.childrenOf.has("bare")).toBe(false);
	});

	it("puts a page whose parent never arrived last, still searchable", (): void => {
		const merged = mergeCascaderIndex(INDEX, new Map([["ghost", [{ value: "stray", label: "Stray" }]]]));
		expect(values(merged.all).at(-1)).toBe("stray");
	});

	it("ignores a link to a value already loaded and roots a link to the root key", (): void => {
		const links = new Map([
			["apple", "veg"],
			["remote", CASCADER_ROOT_KEY],
		]);
		const merged = mergeCascaderIndex(INDEX, new Map(), new Map([["remote", REMOTE]]), links, new Set([CASCADER_ROOT_KEY]));
		expect(merged.parentOf.get("apple")).toBe("fruit");
		expect(merged.parentOf.get("remote")).toBeNull();
		expect(merged.pinned?.has("remote")).toBe(true);
	});
});

describe("selection edges", () => {
	it("skips a descendant the rule rejects, keeping the pressed node", (): void => {
		expect(applyCascadeSelection(INDEX, [], "veg", true, rejectKale)).toEqual(expect.arrayContaining(["veg", "carrot", "leafy"]));
		expect(applyCascadeSelection(INDEX, [], "veg", true, rejectKale)).not.toContain("kale");
	});

	it("leaves a node out of the cascade and the child strategy once its level loaded without it", (): void => {
		const loaded = mergeCascaderIndex(INDEX, new Map(), new Map([["remote", REMOTE]]), new Map([["remote", "fruit"]]), new Set());
		expect(loaded.hidden?.has("remote")).toBe(true);
		expect(applyCascadeSelection(loaded, [], "fruit", true)).not.toContain("remote");
		expect(getCascaderCheckedValues(loaded, ["fruit", "remote"], "child")).toEqual(["fruit", "remote"]);
	});
});

describe("getCascaderTabTarget from outside the stops", () => {
	it("lets the browser out when nothing lies on that side", (): void => {
		const host = document.createElement("div");
		host.innerHTML = '<span id="before"></span><div data-slot="cascader-panel"><button id="only">Only</button></div><span id="after"></span>';
		document.body.append(host);
		const panel = host.querySelector<HTMLElement>('[data-slot="cascader-panel"]');
		if (panel === null) {
			throw new Error("no panel");
		}
		expect(getCascaderTabTarget(panel, host.querySelector("#before"), true)).toBeNull();
		expect(getCascaderTabTarget(panel, host.querySelector("#after"), false)).toBeNull();
	});
});

describe("findCascaderDataIssues edges", () => {
	it("scans without a parent rule, and roots a node whose parent is nothing or unknown", (): void => {
		expect(findCascaderDataIssues(PRODUCE)).toEqual({ duplicates: [], cycles: [] });
		const flat: readonly CascaderNodeBase[] = [
			{ value: "a", label: "A" },
			{ value: "b", label: "B" },
			{ value: "a", label: "Again" },
		];
		const parents = new Map([["b", "nowhere"]]);
		expect(findCascaderDataIssues(flat, (node: CascaderNodeBase): string | undefined => parents.get(node.value))).toEqual({ duplicates: ["a"], cycles: [] });
	});
});
