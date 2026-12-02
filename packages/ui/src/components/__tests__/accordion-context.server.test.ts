// @vitest-environment node
// The accordion's helpers off the browser path. On the server there is no session storage, so nothing is restored.
// The change details an imperative open/close hands base-ui carry no DOM event, so cancelling or letting it
// propagate does nothing.
import { describe, expect, it } from "vitest";

import { createImperativeChangeDetails, readPersistedAccordion } from "../accordion-context";

describe("accordion helpers on the server", () => {
	it("restores nothing without a browser", (): void => {
		expect(readPersistedAccordion("faq")).toBeUndefined();
	});

	it("hands base-ui inert cancel and propagate actions", (): void => {
		const details = createImperativeChangeDetails();

		details.cancel();
		details.allowPropagation();

		expect(details.isCanceled).toBe(false);
		expect(details.isPropagationAllowed).toBe(true);
		expect(details.reason).toBe("none");
	});
});
