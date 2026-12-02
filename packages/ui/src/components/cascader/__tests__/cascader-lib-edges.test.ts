// @vitest-environment jsdom
// The cascader library's edge paths: focus going home (search field, popup, or a bare panel made focusable once),
// Tab targets from outside the stops and off either end, the writing direction from an explicit `dir`, duplicate
// values in a tree or a flat list, an empty query, a path short enough not to collapse, a selection toggled on an
// unknown value, the checked strategies, and data issues (duplicates, cycles, a parent that does not exist).
import { afterEach, describe, expect, it } from "vitest";

import {
	applyCascadeSelection,
	buildCascaderIndex,
	collapseCascaderPath,
	findCascaderDataIssues,
	focusCascaderHome,
	getCascaderCheckedValues,
	getCascaderTabTarget,
	isCascaderRtl,
	matchesCascaderQuery,
} from "../cascader-lib";
import type { CascaderNode } from "../cascader-types";

afterEach((): void => {
	document.body.replaceChildren();
});

function mount(html: string): HTMLElement {
	const host = document.createElement("div");
	host.innerHTML = html;
	document.body.append(host);
	return host;
}

function required(root: ParentNode, selector: string): HTMLElement {
	const found = root.querySelector<HTMLElement>(selector);
	if (found === null) {
		throw new Error(`no ${selector}`);
	}
	return found;
}

describe("focusCascaderHome", () => {
	it("goes to the search field, else the popup, else the panel itself, made focusable once", () => {
		const withField = mount('<div data-slot="cascader-panel"><input data-slot="cascader-input" /><button>x</button></div>');
		focusCascaderHome(required(withField, "button"));
		expect(document.activeElement).toBe(required(withField, "input"));

		const inPopup = mount('<div data-slot="cascader-content" tabindex="-1"><div data-slot="cascader-panel"><button>y</button></div></div>');
		focusCascaderHome(required(inPopup, "button"));
		expect(document.activeElement).toBe(required(inPopup, '[data-slot="cascader-content"]'));

		const bare = mount('<div data-slot="cascader-panel"><button>z</button></div>');
		const panel = required(bare, '[data-slot="cascader-panel"]');
		focusCascaderHome(required(bare, "button"));
		expect(panel.getAttribute("tabindex")).toBe("-1");
		expect(document.activeElement).toBe(panel);
		focusCascaderHome(required(bare, "button"));
		expect(panel.getAttribute("tabindex")).toBe("-1");
	});
});

describe("getCascaderTabTarget", () => {
	it("lets the browser out with no stops, from nowhere, or off either end, and finds the stop around an outside element", () => {
		const empty = mount('<div data-slot="cascader-panel"></div>');
		expect(getCascaderTabTarget(required(empty, "div"), null, false)).toBeNull();

		const host = mount('<div data-slot="cascader-panel"><button id="a">a</button><span id="gap">gap</span><button id="b">b</button></div>');
		const panel = required(host, '[data-slot="cascader-panel"]');
		expect(getCascaderTabTarget(panel, null, false)).toBeNull();
		const first = required(host, "#a");
		const gap = required(host, "#gap");
		expect(getCascaderTabTarget(panel, first, true)).toBeNull();
		expect(getCascaderTabTarget(panel, gap, false)?.id).toBe("b");
		expect(getCascaderTabTarget(panel, gap, true)?.id).toBe("a");
		expect(getCascaderTabTarget(panel, required(host, "#b"), false)).toBeNull();
	});
});

describe("isCascaderRtl", () => {
	it("reads an explicit dir either way, and the provider only when it says rtl", () => {
		const host = mount('<div dir="ltr"><span id="l">l</span></div><div dir="RTL"><span id="r">r</span></div><span id="none">n</span>');
		expect(isCascaderRtl(required(host, "#l"), "ltr")).toBe(false);
		expect(isCascaderRtl(required(host, "#r"), "ltr")).toBe(true);
		expect(isCascaderRtl(required(host, "#none"), "rtl")).toBe(true);
	});
});

interface Flat {
	readonly parent?: string;
}

/** A flat list read through `getParent`, with a value listed twice and a parent that does not exist. */
const FLAT: readonly CascaderNode<Flat>[] = [
	{ value: "root", label: "Root" },
	{ value: "leaf", label: "Leaf", data: { parent: "root" } },
	{ value: "leaf", label: "Leaf again", data: { parent: "root" } },
	{ value: "orphan", label: "Orphan", data: { parent: "missing" } },
];

function parentOf(node: CascaderNode<Flat>): string | undefined {
	return node.data?.parent;
}

describe("indexes over duplicate values", () => {
	it("keeps the first of a value listed twice, flat or nested", () => {
		const flat = buildCascaderIndex(FLAT, parentOf);
		expect(flat.byValue.get("leaf")?.label).toBe("Leaf");
		expect(flat.parentOf.get("orphan")).toBeNull();

		const nested = buildCascaderIndex<CascaderNode<Flat>>([
			{ value: "a", label: "A", children: [{ value: "x", label: "X" }] },
			{ value: "b", label: "B", children: [{ value: "x", label: "X twice" }] },
		]);
		expect(nested.byValue.get("x")?.label).toBe("X");
	});
});

describe("queries, paths and selections", () => {
	it("matches everything for an empty query, and keeps a short path whole", () => {
		expect(matchesCascaderQuery({ value: "v", label: "Anything" }, "")).toBe(true);
		const path = [
			{ value: "a", label: "A" },
			{ value: "b", label: "B" },
			{ value: "c", label: "C" },
		];
		expect(collapseCascaderPath(path, { maxSegments: 2, collapse: "middle" }).length).toBeGreaterThan(0);
		expect(collapseCascaderPath(path, { maxSegments: 3 })).toHaveLength(3);
	});

	it("toggles an unknown value on and off, and reports checked values by strategy", () => {
		const index = buildCascaderIndex<CascaderNode<Flat>>([
			{
				value: "p",
				label: "P",
				children: [
					{ value: "c1", label: "C1" },
					{ value: "c2", label: "C2" },
				],
			},
		]);
		expect(applyCascadeSelection(index, [], "late", true)).toEqual(["late"]);
		expect(applyCascadeSelection(index, ["late"], "late", false)).toEqual([]);

		const all = applyCascadeSelection(index, [], "p", true);
		expect(getCascaderCheckedValues(index, all, "all")).toEqual(all);
		expect(getCascaderCheckedValues(index, all, "parent")).toEqual(["p"]);
		expect(getCascaderCheckedValues(index, all, "child")).toEqual(expect.arrayContaining(["c1", "c2"]));
	});
});

describe("findCascaderDataIssues", () => {
	it("reports duplicates and cycles, and treats an unknown parent as a root", () => {
		const cyclic: readonly CascaderNode<Flat>[] = [
			{ value: "x", label: "X", data: { parent: "y" } },
			{ value: "y", label: "Y", data: { parent: "x" } },
			{ value: "z", label: "Z", data: { parent: "nowhere" } },
			{ value: "z", label: "Z twice", data: { parent: "x" } },
			{ value: "n", label: "Nested", children: [{ value: "n1", label: "N1" }] },
		];
		const issues = findCascaderDataIssues(cyclic, parentOf);

		expect(issues.duplicates).toEqual(["z"]);
		expect(issues.cycles).toEqual(expect.arrayContaining(["x", "y"]));
		expect(issues.cycles).not.toContain("z");
	});
});
