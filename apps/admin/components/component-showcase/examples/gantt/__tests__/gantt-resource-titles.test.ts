import { describe, expect, it } from "vitest";

import { leafResourceTitles } from "@/components/component-showcase/examples/gantt/gantt-resource-titles";

describe("leafResourceTitles", () => {
	it("names every row across the groups, and skips a group with no rows", () => {
		const titles = leafResourceTitles([
			{ id: "build", title: "Build", children: [{ id: "api", title: "API work" }] },
			{ id: "empty", title: "Not staffed yet" },
			{ id: "rollout", title: "Rollout", children: [{ id: "live", title: "Go live" }] },
		]);

		expect([...titles]).toEqual([
			["api", "API work"],
			["live", "Go live"],
		]);
	});
});
