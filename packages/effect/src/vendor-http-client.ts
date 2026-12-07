import { NodeHttpClient } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http";

/**
 * What every request to one vendor shares: its API's base URL and fixed headers (an `Authorization`, a version
 * header). Secrets arrive here from the product's validated options; they never appear in logs (Effect's HTTP client
 * redacts `authorization` and similar headers in its errors and traces).
 */
export interface VendorEndpoint {
	/** The API root, e.g. `https://api.hit-pay.com/v1`; request paths are appended to it. */
	readonly baseUrl: string;
	readonly headers: Readonly<Record<string, string>>;
}

/**
 * Runs one request with trace propagation off. Effect's HTTP client writes `traceparent` and `b3` headers by
 * default; sent to a third party they would hand out this service's internal trace ids for nothing (the vendor's
 * spans are not ours to join). The client span is still recorded locally.
 *
 * **Design:** SRP — one setting, applied per request through Effect's own context reference.
 */
function withoutTracePropagation<TError, TServices>(
	send: Effect.Effect<HttpClientResponse.HttpClientResponse, TError, TServices>,
): Effect.Effect<HttpClientResponse.HttpClientResponse, TError, TServices> {
	return Effect.provideService(send, HttpClient.TracerPropagationEnabled, false);
}

/**
 * Wraps an `HttpClient` layer so every request is sent to the vendor's base URL with its fixed headers, and without
 * this service's trace headers. Works on any
 * layer: the real Node client in production, the scripted client in tests — so tests exercise the same request
 * shaping production does.
 *
 * **How to use:** `forVendor(NodeHttpClient.layerUndici, { baseUrl, headers })`, or {@link vendorHttpClientLayer}.
 * **Where to use:** building a kit's live layer (and its test layer).
 * **Design:** OCP / Decorator — adds behaviour to an existing client without changing it; DIP — takes any
 * `HttpClient` layer.
 *
 * @example
 * const live = forVendor(NodeHttpClient.layerUndici, { baseUrl: "https://api.resend.com", headers: { authorization: `Bearer ${key}` } });
 */
export function forVendor<TError>(base: Layer.Layer<HttpClient.HttpClient, TError>, endpoint: VendorEndpoint): Layer.Layer<HttpClient.HttpClient, TError> {
	const shaped = Layer.effect(
		HttpClient.HttpClient,
		Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient;
			const shapedClient = HttpClient.mapRequest(client, (request: HttpClientRequest.HttpClientRequest): HttpClientRequest.HttpClientRequest =>
				HttpClientRequest.setHeaders(HttpClientRequest.prependUrl(request, endpoint.baseUrl), endpoint.headers),
			);
			return HttpClient.transform(shapedClient, withoutTracePropagation);
		}),
	);
	return Layer.provide(shaped, base);
}

/**
 * The production HTTP client for one vendor: Node's undici client (connection pooling, HTTP/1.1 and, where the
 * vendor offers it, HTTP/2) shaped by {@link forVendor}.
 *
 * **How to use:** `Layer.provide(KitProgramsLive, vendorHttpClientLayer({ baseUrl, headers }))`.
 * **Where to use:** a kit's live layer; tests use `scriptedHttpClient` from `@kit/effect/testing` instead.
 * **Design:** SRP — composition of the platform layer and the vendor shaping, nothing else.
 */
export function vendorHttpClientLayer(endpoint: VendorEndpoint): Layer.Layer<HttpClient.HttpClient> {
	return forVendor(NodeHttpClient.layerUndici, endpoint);
}
