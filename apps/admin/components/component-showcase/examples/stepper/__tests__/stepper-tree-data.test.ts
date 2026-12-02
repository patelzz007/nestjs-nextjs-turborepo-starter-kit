// The tree-backed steppers' data lookups, walked the way their trees load them: every folder resolves its children,
// a step has none, and an id the data does not hold falls back instead of throwing mid-render.
import { describe, expect, it } from "vitest";

import { childrenOf as stepper20Children } from "../stepper-20";
import { childrenOf as stepper21Children } from "../stepper-21";

/** More nodes than either sample holds, so a walk always ends. */
const MAX_NODES = 500;

/** Every id reachable from `roots`, breadth first. */
function walk(childrenOf: (id: string) => string[], roots: readonly string[]): string[] {
	const seen: string[] = [];
	const queue: string[] = [...roots];
	for (let next = queue.shift(); next !== undefined && seen.length < MAX_NODES; next = queue.shift()) {
		seen.push(next);
		queue.push(...childrenOf(next));
	}
	return seen;
}

describe("stepper tree data", () => {
	it("stepper-20 treats an unknown id as a childless item, and its steps as leaves", () => {
		expect(stepper20Children("not-in-the-data")).toEqual([]);
		const ids = walk(stepper20Children, ["PO-2026-10021"]);
		expect(ids.length).toBeGreaterThan(1);
		expect(ids.some((id: string): boolean => stepper20Children(id).length === 0)).toBe(true);
	});

	it("stepper-21 falls back to the root for an unknown id, and its checks are leaves", () => {
		const roots = stepper21Children("not-in-the-data");
		expect(roots.length).toBeGreaterThan(0);
		const ids = walk(stepper21Children, roots);
		expect(ids.some((id: string): boolean => stepper21Children(id).length === 0)).toBe(true);
	});
});
