// The API boundary under Jest: `fetch` answers per "METHOD /path" with the
// standard envelopes (ADR 016, ADR 022). Everything above fetch — the
// api-client, its validation and refresh, TanStack Query — is the real code.

import type { DataValue } from "@workspace/shared";
import { z } from "zod";

const META = { correlationId: "corr-test", timestamp: 1_791_504_000_000 };

/** What a route answers. */
export interface StubResponse {
	readonly kind: "response";
	readonly status: number;
	readonly body: DataValue;
}

/** `{ success: true, data }` with a 200 (or `status`). */
export function ok(data: DataValue, status = 200): StubResponse {
	return { kind: "response", status, body: { success: true, data, meta: META } };
}

/** Where a page sits in a longer list (the list grammar's `meta`). */
export interface StubPagePosition {
	readonly page: number;
	readonly limit: number;
	readonly total: number;
	readonly nextCursor: string | null;
}

/** A paginated list answer: `data` is the page's items, `meta` carries the pagination. One page holding `items` by default. */
export function okPage(items: readonly DataValue[], position: Partial<StubPagePosition> = {}): StubResponse {
	const limit = position.limit ?? Math.max(items.length, 1);
	const total = position.total ?? items.length;
	const page = position.page ?? 1;
	const totalPages = Math.max(1, Math.ceil(total / limit));
	return {
		kind: "response",
		status: 200,
		body: {
			success: true,
			data: [...items],
			meta: { ...META, limit, total, page, totalPages, nextCursor: position.nextCursor ?? null, hasNext: page < totalPages, hasPrevious: page > 1 },
		},
	};
}

/** The standard error envelope. */
export function fail(status: number, code: string, message: string, details?: DataValue): StubResponse {
	return { kind: "response", status, body: { success: false, error: { code, message, ...(details === undefined ? {} : { details }) }, meta: META } };
}

/** No answer at all (no connection, the API unreachable): `fetch` fails as React Native's does, with a TypeError. */
export interface StubUnreachable {
	readonly kind: "unreachable";
}

export const UNREACHABLE: StubUnreachable = { kind: "unreachable" };

/** The message React Native's `fetch` fails with when there is no connection. */
const NETWORK_FAILURE_MESSAGE = "Network request failed";

/** One recorded request. */
export interface StubCall {
	readonly method: string;
	readonly path: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: string | null;
}

/** What one call is answered with: a response, or no answer at all. */
export type StubAnswer = StubResponse | StubUnreachable;

/** A handler answers at once, or later (a promise: the request stays in flight until it settles). */
export type StubHandler = (call: StubCall) => StubAnswer | Promise<StubAnswer>;

/** A route whose answer depends on the request or on earlier calls. */
export interface DynamicStubRoute {
	readonly kind: "dynamic";
	readonly handle: StubHandler;
}

export type StubRoute = StubResponse | StubUnreachable | DynamicStubRoute;

export function dynamic(handle: StubHandler): DynamicStubRoute {
	return { kind: "dynamic", handle };
}

/** A route held in flight until the test answers it: for what a screen shows while it waits. */
export interface HeldStubRoute {
	readonly route: DynamicStubRoute;
	/** Answers every request held so far, and every later one at once. */
	readonly answer: (answer: StubAnswer) => void;
}

export function held(): HeldStubRoute {
	let settle: (answer: StubAnswer) => void = (): void => undefined;
	const pending = new Promise<StubAnswer>((resolve: (answer: StubAnswer) => void): void => {
		settle = resolve;
	});
	return {
		route: dynamic(() => pending),
		answer: (answer: StubAnswer): void => {
			settle(answer);
		},
	};
}

export interface ApiStub {
	readonly calls: StubCall[];
	/** The calls to "METHOD /path". */
	readonly callsTo: (route: string) => StubCall[];
}

const API_PREFIX = "/api/v1";

function headersOf(init: RequestInit | undefined): Record<string, string> {
	const result: Record<string, string> = {};
	new Headers(init?.headers).forEach((value: string, key: string): void => {
		result[key.toLowerCase()] = value;
	});
	return result;
}

/** Whether `call` is a request to `key` — with exactly its query when `key` has one, with any query otherwise. */
function matchesRouteKey(call: StubCall, key: string): boolean {
	const [pathOnly = call.path] = call.path.split("?");
	return `${call.method} ${call.path}` === key || (!key.includes("?") && `${call.method} ${pathOnly}` === key);
}

/**
 * Replaces `fetch`. Routes are keyed "POST /auth/login" (without the version
 * prefix) and answer a fixed response (`ok` / `fail`), no answer at all
 * (`UNREACHABLE`: fetch fails as with no connection), or a `dynamic` one; an
 * unknown route answers 404 so a test never hangs on it. A key with a query
 * string matches only that query; a key without one matches any query (the
 * recorded call keeps it, so a test can still check what was asked).
 */
export function stubApi(routes: Readonly<Record<string, StubRoute>>): ApiStub {
	const calls: StubCall[] = [];
	const fetchStub = jest.fn((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const url = new URL(input instanceof Request ? input.url : input.toString());
		const path = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) : url.pathname;
		const call: StubCall = {
			method: init?.method ?? "GET",
			path: `${path}${url.search}`,
			headers: headersOf(init),
			body: z.string().safeParse(init?.body).data ?? null,
		};
		calls.push(call);
		const route = routes[`${call.method} ${call.path}`] ?? routes[`${call.method} ${path}`];
		const answer: StubAnswer | Promise<StubAnswer> =
			route === undefined ? fail(404, "NOT_FOUND", `No stub for ${call.method} ${call.path}`) : route.kind === "dynamic" ? route.handle(call) : route;
		return Promise.resolve(answer).then((settled: StubAnswer): Promise<Response> => {
			if (settled.kind === "unreachable") {
				return Promise.reject(new TypeError(NETWORK_FAILURE_MESSAGE));
			}
			return Promise.resolve(new Response(JSON.stringify(settled.body), { status: settled.status, headers: { "content-type": "application/json" } }));
		});
	});
	globalThis.fetch = fetchStub;
	return { calls, callsTo: (key: string): StubCall[] => calls.filter((call: StubCall): boolean => matchesRouteKey(call, key)) };
}
