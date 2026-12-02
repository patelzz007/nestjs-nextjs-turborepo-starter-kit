// @vitest-environment jsdom
// A table's saved preferences in the browser: read back only when valid, written as a merge, and a full or
// blocked storage never breaks the table.
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLocalStorageDataTableStorage } from "../storage";

afterEach((): void => {
	window.localStorage.clear();
	vi.restoreAllMocks();
});

describe("createLocalStorageDataTableStorage", () => {
	it("reads nothing for a table that saved nothing", () => {
		expect(createLocalStorageDataTableStorage().read("users")).toBeNull();
	});

	it("merges each write into what the table saved before, per namespace", () => {
		const storage = createLocalStorageDataTableStorage("admin");

		storage.write("users", { pageSize: 50 });
		storage.write("users", { density: "compact" });

		expect(storage.read("users")).toEqual({ pageSize: 50, density: "compact" });
		expect(createLocalStorageDataTableStorage("merchant").read("users")).toBeNull();
	});

	it("writes nothing the preferences contract refuses", () => {
		const storage = createLocalStorageDataTableStorage();

		storage.write("users", { pageSize: -1 });

		expect(storage.read("users")).toBeNull();
	});

	it("starts over from a saved entry it cannot read", () => {
		window.localStorage.setItem("datatable:v2:default:users", "not json");
		const storage = createLocalStorageDataTableStorage();

		storage.write("users", { pageSize: 20 });

		expect(storage.read("users")).toEqual({ pageSize: 20 });
	});

	it("warns instead of failing when the browser refuses to store", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation((): void => undefined);
		vi.spyOn(Storage.prototype, "setItem").mockImplementation((): void => {
			throw new DOMException("Quota exceeded", "QuotaExceededError");
		});

		createLocalStorageDataTableStorage().write("users", { pageSize: 20 });

		expect(warn).toHaveBeenCalledWith("[DataTable] Failed to persist preferences:", expect.any(DOMException));
	});
});
