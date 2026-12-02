// @vitest-environment node
// The shared ResizeObserver stand-in accepts every call a real observer takes and reports nothing.
import { describe, expect, it } from "vitest";

import { ResizeObserverStub } from "../resize-observer-stub";

describe("ResizeObserverStub", (): void => {
	it("observes, unobserves and disconnects without reporting anything", (): void => {
		const observer = new ResizeObserverStub();

		expect((): void => {
			observer.observe();
			observer.unobserve();
			observer.disconnect();
		}).not.toThrow();
	});
});
