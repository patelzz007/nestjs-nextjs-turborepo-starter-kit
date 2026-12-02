// The web app's server caller is the shared one, sending the web client's cookies.
import { describe, expect, it, vi } from "vitest";

const { createServerCaller } = vi.hoisted(() => ({ createServerCaller: vi.fn<(options: { readonly clientType: string }) => object>() }));

vi.mock("@workspace/client/lib/api/server-api", () => ({ createServerCaller }));

const { createWebServerCaller } = await import("@/lib/web-server-api");

describe("createWebServerCaller", () => {
	it("asks for a caller as the web client", () => {
		const caller = {};
		createServerCaller.mockReturnValue(caller);

		expect(createWebServerCaller()).toBe(caller);
		expect(createServerCaller).toHaveBeenCalledWith({ clientType: "web" });
	});
});
