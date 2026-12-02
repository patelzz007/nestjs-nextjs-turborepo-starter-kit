// @vitest-environment jsdom
// In the browser the badge follows the tab's real visibility (the node-side default, no document, is in status-badge.test.ts).
import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultVisibilitySource, isDocumentVisible } from "../status-badge-helpers";

afterEach((): void => {
	vi.restoreAllMocks();
});

describe("tab visibility in the browser", () => {
	it("reads whether the tab is visible", () => {
		vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
		expect(isDocumentVisible()).toBe(false);

		vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
		expect(isDocumentVisible()).toBe(true);
	});

	it("hears the tab's visibility changes", () => {
		const heard = vi.fn();
		const subscription = defaultVisibilitySource().subscribe(heard);

		document.dispatchEvent(new Event("visibilitychange"));
		subscription.unsubscribe();

		expect(heard).toHaveBeenCalledTimes(1);
	});
});
