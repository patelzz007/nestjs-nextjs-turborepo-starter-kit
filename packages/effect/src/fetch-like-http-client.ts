import { Effect, Layer } from "effect";
import { HttpClient, HttpClientError, type HttpClientRequest, type HttpClientResponse } from "effect/http";

import { requestBodyText } from "./request-body-text";
import { webResponse } from "./web-response";

/** What a fetch-shaped function is asked to send: the method, the headers and the body as text (absent when none). */
export interface FetchLikeRequest {
	readonly method: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body?: string;
}

/** What a fetch-shaped function answers: the status and the body as text. */
export interface FetchLikeResponse {
	readonly status: number;
	readonly text: string;
}

/**
 * The smallest HTTP seam a product can hand a kit: one function from a URL and a request to a status and a text body.
 * A rejection means the request never got an answer.
 */
export type FetchLike = (url: string, request: FetchLikeRequest) => Promise<FetchLikeResponse>;

/** The outcome of one fetch-shaped call, a rejection included (so the Effect side never handles an unknown value). */
type FetchLikeOutcome = { readonly kind: "answer"; readonly answer: FetchLikeResponse } | { readonly kind: "no-answer"; readonly description: string };

/** What a transport failure is called when the rejection carries no message. */
const NO_ANSWER_DESCRIPTION = "the request got no answer";

/**
 * An Effect `HttpClient` layer over a fetch-shaped function. Every request a kit builds (base URL and headers already
 * applied by `forVendor`) is handed to the function as a URL, a method, headers and a text body; its answer becomes the
 * response, and a rejection becomes a transport failure, so a kit's retry policy treats it like a dropped connection.
 * The failure keeps an `Error`'s own message only; anything else rejected is never stringified (it could hold
 * anything), so nothing but a fixed phrase reaches a log.
 *
 * **How to use:** `forVendor(fetchLikeHttpClient(myFetch), { baseUrl, headers })`, or pass it as a kit's transport.
 * **Where to use:** products that already own a fetch-shaped seam (a recording fake in their own tests, a proxying
 * client); production kits default to the undici layer.
 * **Design:** Adapter — makes a plain function look like Effect's `HttpClient` service (DIP: kits keep depending on the
 * service); LSP — programs cannot tell it from the Node client; Encapsulation — the rejection is translated here once.
 *
 * @example
 * const transport = fetchLikeHttpClient(async (url, request) => ({ status: 200, text: "{}" }));
 */
export function fetchLikeHttpClient(fetchLike: FetchLike): Layer.Layer<HttpClient.HttpClient> {
	const client = HttpClient.make(
		(request: HttpClientRequest.HttpClientRequest, url: URL): Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError> => {
			const body = requestBodyText(request);
			const call = (): Promise<FetchLikeOutcome> =>
				fetchLike(url.toString(), { method: request.method, headers: { ...request.headers }, ...(body === null ? {} : { body }) })
					.then((answer: FetchLikeResponse): FetchLikeOutcome => ({ kind: "answer", answer }))
					.catch((error: unknown): FetchLikeOutcome => ({
						kind: "no-answer",
						description: error instanceof Error && error.message.length > 0 ? error.message : NO_ANSWER_DESCRIPTION,
					}));
			return Effect.flatMap(Effect.promise(call), (outcome: FetchLikeOutcome): Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError> =>
				outcome.kind === "answer"
					? Effect.succeed(webResponse(request, outcome.answer.status, outcome.answer.text, {}))
					: Effect.fail(new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request, description: outcome.description }) })),
			);
		},
	);
	return Layer.succeed(HttpClient.HttpClient, client);
}
