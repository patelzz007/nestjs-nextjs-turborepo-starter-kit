// @vitest-environment jsdom
// `browserStorage`: one instance per kind, over the page's real storage — or over memory alone when the browser
// refuses access to it (a SecurityError, e.g. blocked site data). The wrapper itself is browser-storage.test.ts's.
import { afterEach, describe, expect, it, vi } from "vitest";

function freshModule(): Promise<typeof import("../browser-storage")> {
	vi.resetModules();
	return import("../browser-storage");
}

afterEach((): void => {
	vi.restoreAllMocks();
	window.localStorage.clear();
});

describe("browserStorage", () => {
	it("opens each kind once, over the page's own storage", async () => {
		const { browserStorage } = await freshModule();

		const local = browserStorage("local");
		local.setItem("theme", "dark");

		expect(browserStorage("local")).toBe(local);
		expect(window.localStorage.getItem("theme")).toBe("dark");
		expect(browserStorage("session")).not.toBe(local);
	});

	it("remembers values for the page only when the browser refuses access", async () => {
		vi.spyOn(window, "localStorage", "get").mockImplementation((): Storage => {
			throw new DOMException("The operation is insecure.", "SecurityError");
		});
		const { browserStorage } = await freshModule();

		const local = browserStorage("local");
		local.setItem("theme", "dark");

		expect(local.getItem("theme")).toBe("dark");
	});

	it("reports a write the quota refused on the console", async () => {
		vi.spyOn(Storage.prototype, "setItem").mockImplementation((): void => {
			throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
		});
		const warn = vi.spyOn(console, "warn").mockImplementation((): void => undefined);
		const { browserStorage } = await freshModule();

		browserStorage("local").setItem("theme", "dark");

		expect(warn).toHaveBeenCalledTimes(1);
	});

	it("lets any other failure to open the storage through (a programming error)", async () => {
		vi.spyOn(window, "sessionStorage", "get").mockImplementation((): Storage => {
			throw new TypeError("not a storage");
		});
		const { browserStorage } = await freshModule();

		expect(() => browserStorage("session")).toThrow(TypeError);
	});
});
