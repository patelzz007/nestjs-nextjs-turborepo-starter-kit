// @vitest-environment node
// On the server (no window) a table's preferences are neither read nor written: the browser render loads them.
import { describe, expect, it } from "vitest";

import { createLocalStorageDataTableStorage } from "../storage";

describe("createLocalStorageDataTableStorage on the server", () => {
	it("reads nothing and writes nothing without a browser", () => {
		const storage = createLocalStorageDataTableStorage();

		expect((): void => {
			storage.write("users", { pageSize: 20 });
		}).not.toThrow();
		expect(storage.read("users")).toBeNull();
	});
});
