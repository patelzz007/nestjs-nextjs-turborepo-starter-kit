// A flowchart the site lays out in neither of the directions it suggests (Pele's layout made the call on its own):
// the mismatch names "another layout" rather than a direction the writer could pick.
import { describe, expect, it, vi } from "vitest";

import { directionMismatch } from "../diagram-direction";
import { DIAGRAM_LAYOUT_OPTIONS } from "../diagram-layout";

vi.mock("pele", async (importOriginal) => {
	const actual = await importOriginal<typeof import("pele")>();
	return {
		...actual,
		// The site's own layout options give one drawing; any chart drawn as written gives its own text back.
		render: (source: string, options: Parameters<typeof actual.render>[1]): ReturnType<typeof actual.render> => ({
			...actual.render("flowchart TD\n  A --> B", {}),
			svg: options !== undefined && Object.keys(DIAGRAM_LAYOUT_OPTIONS).every((key) => key in options) ? "site layout" : source,
		}),
	};
});

describe("directionMismatch, another layout", () => {
	it("names neither direction when the site's layout is neither", () => {
		expect(directionMismatch("flowchart LR\n  A --> B\n")).toEqual({ written: "LR", shown: "another layout" });
	});
});
