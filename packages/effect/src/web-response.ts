import { HttpClientResponse, type HttpClientRequest } from "effect/http";

/** Statuses whose response has no body by definition (Fetch standard "null body status"): 101, 204, 205, 304. */
const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([101, 204, 205, 304]);

/**
 * An Effect HTTP response built from a status, a text body and headers. A null-body status drops the body (the
 * Fetch `Response` constructor refuses one), so a 204 answer can be scripted like any other.
 *
 * **How to use:** `webResponse(request, 200, '{"id":"pr_1"}', { "content-type": "application/json" })` inside an
 * `HttpClient.make` handler.
 * **Where to use:** clients that produce answers themselves (the scripted test client, the fetch-shaped bridge).
 * **Design:** SRP — one construction shared by both clients (DRY); Encapsulation — the null-body rule lives here once.
 */
export function webResponse(
	request: HttpClientRequest.HttpClientRequest,
	status: number,
	body: string,
	headers: Readonly<Record<string, string>>,
): HttpClientResponse.HttpClientResponse {
	return HttpClientResponse.fromWeb(request, new Response(NULL_BODY_STATUSES.has(status) ? null : body, { status, headers: { ...headers } }));
}
