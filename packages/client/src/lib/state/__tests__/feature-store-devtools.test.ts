// The DevTools switch is read once, when the module loads: here the runtime says "development" (and the test
// runs outside a browser, so `isServer` is true), which must still leave DevTools off on the server.
import { describe, expect, it, vi } from "vitest";

vi.mock("../../api/config", async (importOriginal: () => Promise<object>) => ({ ...(await importOriginal()), RUNTIME_NODE_ENV: "development" }));

const { createFeatureStore } = await import("../feature-store");

interface Count {
	readonly count: number;
}

describe("createFeatureStore in development", () => {
	it("still builds a working store when the development runtime runs on the server", () => {
		const store = createFeatureStore<Count, { readonly type: "[ Count ] Bumped" }>({
			name: "Count · test",
			initialState: { count: 0 },
			reducer: (state: Count): Count => ({ count: state.count + 1 }),
		});

		store.dispatch({ type: "[ Count ] Bumped" });

		expect(store.getState()).toEqual({ count: 1 });
	});
});
