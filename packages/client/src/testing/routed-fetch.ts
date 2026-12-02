// ============================================
// testing/routed-fetch.ts — a stand-in for the network that answers by route (tests only)
// ============================================
// Flows that make several calls (an upload: ticket → storage → complete) are tested against the REAL client
// (`useApi`, so every request and answer goes through the same contracts as in the app) over this fetch: each
// call is answered by the first route matching its method and path, and recorded. A call no route matches
// rejects, naming it, so a flow that calls something unexpected fails loudly.
import { renderHook } from "@testing-library/react";
import type { FetchImpl } from "@workspace/api-client/testing";
import { JsonValueSchema, type AuthClientType, type DataValue, type JsonValue } from "@workspace/shared";
import { vi, type Mock } from "vitest";
import { z } from "zod";

import { apiRouter, type ApiRouter } from "../lib/api/endpoints";
import { useApi, type ApiClient } from "../lib/api/use-api";
import { envelopeFixture } from "./auth-fixtures";

/** The API origin the test client talks to (never a real endpoint). */
export const TEST_API_BASE_URL = "http://api.test";

/** One call the routed fetch received. */
export interface RoutedCall {
	readonly method: string;
	readonly url: URL;
	readonly init: RequestInit;
}

/** Answers the calls whose method and path (the URL's pathname) match. */
export interface FetchRoute {
	readonly method: string;
	readonly path: RegExp;
	readonly answer: (call: RoutedCall) => Response | Promise<Response>;
}

/** A routed fetch, with every call it received. */
export interface RoutedFetch {
	readonly fetch: Mock<FetchImpl>;
	readonly calls: RoutedCall[];
}

export function routedFetch(routes: readonly FetchRoute[]): RoutedFetch {
	const calls: RoutedCall[] = [];
	const fetch = vi.fn<FetchImpl>((input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		const method = (init.method ?? "GET").toUpperCase();
		const call: RoutedCall = { method, url, init };
		calls.push(call);
		const route = routes.find((candidate: FetchRoute): boolean => candidate.method === method && candidate.path.test(url.pathname));
		if (route === undefined) {
			return Promise.reject(new Error(`No route for ${method} ${url.pathname}`));
		}
		return Promise.resolve(route.answer(call));
	});
	return { fetch, calls };
}

/** `data` in the API's success envelope, as a JSON response. */
export function envelopeResponse(data: DataValue, status = 200): Response {
	return new Response(JSON.stringify(envelopeFixture(data)), { status, headers: { "content-type": "application/json" } });
}

/** The request body a call sent, read as JSON (an upload's form or file body reads as `null`). */
export function jsonBodyOf(call: RoutedCall | undefined): JsonValue {
	const text = z.string().safeParse(call?.init.body);
	return text.success ? JsonValueSchema.parse(JSON.parse(text.data)) : null;
}

/** The app's real API client (cookie transport) for `clientType`, built outside a component. */
export function testApiClient(clientType: AuthClientType = "merchant"): ApiClient<ApiRouter> {
	const { result } = renderHook(() =>
		useApi(
			apiRouter,
			TEST_API_BASE_URL,
			clientType,
			(): void => undefined,
			(): Promise<"ok"> => Promise.resolve("ok"),
		),
	);
	return result.current;
}
