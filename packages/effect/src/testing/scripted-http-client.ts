import { Effect, Layer } from "effect";
import { HttpClient, HttpClientError, type HttpClientRequest, type HttpClientResponse } from "effect/http";

import { requestBodyText } from "../request-body-text";
import { webResponse } from "../web-response";

/** One scripted answer: a status, a body and headers; or a transport failure (the request never got an answer). */
export type ScriptedAnswer =
	| { readonly kind: "response"; readonly status: number; readonly body: string; readonly headers?: Readonly<Record<string, string>> }
	| { readonly kind: "transport-failure"; readonly description: string };

/** A request as the scripted client received it: what a test asserts on. */
export interface RecordedRequest {
	readonly method: string;
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
	/** The body as text (JSON bodies as their JSON text), or null when the request had none. */
	readonly body: string | null;
}

/**
 * A JSON answer with status 200 unless given: the common case of a scripted vendor response.
 *
 * **How to use:** `scriptedHttpClient([jsonAnswer({ id: "pr_1" }), jsonAnswer({ error: "nope" }, 422)])`.
 * **Where to use:** kit tests (E8: no live vendor calls).
 * **Design:** SRP — builds one value.
 */
export function jsonAnswer(body: object, status: number = HTTP_OK): ScriptedAnswer {
	return { kind: "response", status, body: JSON.stringify(body), headers: { "content-type": "application/json" } };
}

/** The status of a plain success. */
const HTTP_OK = 200;

/**
 * A test `HttpClient` that answers from a script, in order, and records every request. A request beyond the script
 * fails the test loudly (a transport failure naming the request), so an unexpected extra call never passes silently.
 *
 * **How to use:**
 * ```ts
 * const script = scriptedHttpClient([jsonAnswer({ id: "pr_1" })]);
 * await Effect.runPromise(program.pipe(Effect.provide(script.layer)));
 * expect(script.requests).toEqual([{ method: "POST", url: "https://api.example.com/payment-requests", … }]);
 * ```
 * **Where to use:** tests of Effect kits, instead of any network (decision E8). Wrap it with `forVendor` to test a
 * kit's request shaping exactly as production builds it.
 * **Design:** Polymorphism — implements the same `HttpClient` service the Node client does (LSP: programs cannot tell
 * them apart); Encapsulation — the script and the recording are private to the returned object.
 */
export function scriptedHttpClient(answers: readonly ScriptedAnswer[]): {
	readonly layer: Layer.Layer<HttpClient.HttpClient>;
	readonly requests: readonly RecordedRequest[];
} {
	const requests: RecordedRequest[] = [];
	const remaining = [...answers];
	const client = HttpClient.make(
		(request: HttpClientRequest.HttpClientRequest, url: URL): Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError> => {
			requests.push({ method: request.method, url: url.toString(), headers: { ...request.headers }, body: requestBodyText(request) });
			const answer = remaining.shift();
			if (answer === undefined) {
				return Effect.fail(
					new HttpClientError.HttpClientError({
						reason: new HttpClientError.TransportError({ request, description: `unscripted request: ${request.method} ${url.toString()}` }),
					}),
				);
			}
			if (answer.kind === "transport-failure") {
				return Effect.fail(new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request, description: answer.description }) }));
			}
			return Effect.succeed(webResponse(request, answer.status, answer.body, answer.headers ?? {}));
		},
	);
	return { layer: Layer.succeed(HttpClient.HttpClient, client), requests };
}
