import type { FetchLike, FetchLikeRequest, FetchLikeResponse } from "@kit/effect";
import { z } from "zod";

// What every gateway adapter shares about HTTP: the fetch-shaped seam a product may hand an adapter instead of the
// default undici client (`fetchLikeHttpClient` in `@kit/effect` turns it into Effect's `HttpClient`), and the JSON
// reading of a callback body.

/** A fetch-shaped HTTP function: what a product passes to an adapter to replace its transport (tests, proxies). */
export type ProviderHttp = FetchLike;
/** What a {@link ProviderHttp} is asked to send. */
export type ProviderHttpRequest = FetchLikeRequest;
/** What a {@link ProviderHttp} answers. */
export type ProviderHttpResponse = FetchLikeResponse;

/** Any JSON value a gateway can send (finite numbers only). */
export const JsonValueSchema = z.json();
export type JsonValue = z.output<typeof JsonValueSchema>;

/**
 * A callback body as JSON, or null when it isn't JSON at all (an HTML error page, an empty body, a form).
 *
 * **How to use:** `Schema.safeParse(parseJsonBody(callback.rawBody.toString("utf8")))`.
 * **Where to use:** reading a gateway's callback after its signature checked out, and its envelope.
 * **Design:** SRP — parsing only; a total function (never throws), so a hostile body cannot crash a public route.
 */
export function parseJsonBody(text: string): JsonValue | null {
	try {
		const parsed = JsonValueSchema.safeParse(JSON.parse(text));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}
