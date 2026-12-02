import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchProviderHttp, isSuccessStatus, parseJsonBody } from "../provider-http";

const URL_UNDER_TEST = "https://gateway.test/purchases/";

describe("fetchProviderHttp", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("sends the method, headers and body through fetch with a timeout, and answers the status and text", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response('{"id":"pur_1"}', { status: 201 }));

		await expect(fetchProviderHttp(URL_UNDER_TEST, { method: "POST", headers: { Accept: "application/json" }, body: "{}" })).resolves.toStrictEqual({
			status: 201,
			text: '{"id":"pur_1"}',
		});

		expect(
			fetchSpy.mock.calls.map(([url, init]) => ({ url, method: init?.method, headers: init?.headers, body: init?.body, timed: init?.signal instanceof AbortSignal })),
		).toStrictEqual([{ url: URL_UNDER_TEST, method: "POST", headers: { Accept: "application/json" }, body: "{}", timed: true }]);
	});

	it("sends no body for a call without one", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 200 }));

		await fetchProviderHttp(URL_UNDER_TEST, { method: "GET", headers: {} });

		expect(fetchSpy.mock.calls.map(([, init]) => init?.body)).toStrictEqual([null]);
	});
});

describe("the gateway answer helpers", () => {
	it("treats only 2xx as success", () => {
		const statuses = { informational: 199, ok: 200, lastSuccess: 299, redirect: 300 };

		expect([statuses.informational, statuses.ok, statuses.lastSuccess, statuses.redirect].map(isSuccessStatus)).toStrictEqual([false, true, true, false]);
	});

	it("reads JSON, and answers null for non-JSON or a number JSON can't hold", () => {
		expect(parseJsonBody('{"a":1}')).toStrictEqual({ a: 1 });
		expect(parseJsonBody("<html>")).toBeNull();
		expect(parseJsonBody("1e400")).toBeNull();
	});
});
