// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { leaveForProvider } from "../leave-for-provider";

describe("leaveForProvider", () => {
	it("navigates this tab to the provider's page", () => {
		// jsdom navigates within a document only, so the page stands in for the provider by its fragment.
		leaveForProvider(new URL("#provider", window.location.href).toString());

		expect(window.location.hash).toBe("#provider");
	});
});
