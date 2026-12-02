// The allowlist of widgets that may skip the server render (decision #58): every name is a `*ClientOnly` wrapper, and
// each is listed once, since the ssr-false lint rule reads this list.
import { describe, expect, it } from "vitest";

import { CLIENT_ONLY_WIDGETS } from "../client-only-widgets";

describe("CLIENT_ONLY_WIDGETS", () => {
	it("names only client-only wrappers, each once", () => {
		expect(CLIENT_ONLY_WIDGETS.length).toBeGreaterThan(0);
		expect(new Set(CLIENT_ONLY_WIDGETS).size).toBe(CLIENT_ONLY_WIDGETS.length);
		for (const name of CLIENT_ONLY_WIDGETS) {
			expect(name).toMatch(/ClientOnly$/u);
		}
	});
});
