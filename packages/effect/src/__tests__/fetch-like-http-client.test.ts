import { describe, expect, it } from "@effect/vitest";
import { Effect, Exit } from "effect";
import { HttpClient, HttpClientRequest, type HttpClientError, type HttpClientResponse } from "effect/http";
import { z } from "zod";

import { fetchLikeHttpClient, type FetchLike, type FetchLikeRequest } from "../fetch-like-http-client";
import { sendJson, sendWithoutBody, withJsonBody } from "../send-json";
import { forVendor } from "../vendor-http-client";

const CONTEXT = { vendor: "acme", operation: "op" };

/** A fetch-shaped fake that answers `status`/`text` and records what it was asked. */
function recording(status: number, text: string): { readonly fetchLike: FetchLike; readonly calls: { readonly url: string; readonly request: FetchLikeRequest }[] } {
	const calls: { readonly url: string; readonly request: FetchLikeRequest }[] = [];
	const fetchLike: FetchLike = (url, request) => {
		calls.push({ url, request });
		return Promise.resolve({ status, text });
	};
	return { fetchLike, calls };
}

describe("fetchLikeHttpClient", () => {
	it.effect("hands the shaped request to the function as text and reads its answer", () =>
		Effect.gen(function* () {
			const fake = recording(200, '{"id":"a_1"}');
			const layer = forVendor(fetchLikeHttpClient(fake.fetchLike), { baseUrl: "https://api.acme.test", headers: { authorization: "Bearer k" } });
			const answer = yield* sendJson(withJsonBody(HttpClientRequest.post("/things"), { name: "x" }), z.object({ id: z.string() }), CONTEXT).pipe(Effect.provide(layer));
			expect(answer).toEqual({ id: "a_1" });
			expect(fake.calls).toEqual([
				{
					url: "https://api.acme.test/things",
					request: { method: "POST", headers: { authorization: "Bearer k", "content-type": "application/json", "content-length": "12" }, body: '{"name":"x"}' },
				},
			]);
		}),
	);

	it.effect("sends no body when the request has none, and keeps a null-body status bodiless", () =>
		Effect.gen(function* () {
			const fake = recording(204, "ignored");
			yield* sendWithoutBody(HttpClientRequest.make("DELETE")("https://api.acme.test/things/1"), CONTEXT).pipe(Effect.provide(fetchLikeHttpClient(fake.fetchLike)));
			expect(fake.calls.map(({ request }) => request.body)).toEqual([undefined]);
		}),
	);

	it.effect("turns a rejection into a transport failure, with the rejection's message or a fixed one", () =>
		Effect.gen(function* () {
			const failureOf = (fetchLike: FetchLike): Effect.Effect<HttpClientError.HttpClientError, HttpClientResponse.HttpClientResponse> =>
				Effect.gen(function* () {
					const client = yield* HttpClient.HttpClient;
					return yield* Effect.flip(client.execute(HttpClientRequest.get("https://api.acme.test/x")));
				}).pipe(Effect.provide(fetchLikeHttpClient(fetchLike)));
			expect((yield* failureOf(() => Promise.reject(new TypeError("fetch failed")))).reason).toMatchObject({ _tag: "TransportError", description: "fetch failed" });
			expect((yield* failureOf(() => Promise.reject(new Error("")))).reason).toMatchObject({ _tag: "TransportError", description: "the request got no answer" });
			const failed = yield* Effect.exit(
				sendWithoutBody(HttpClientRequest.get("https://api.acme.test/x"), CONTEXT).pipe(Effect.provide(fetchLikeHttpClient(() => Promise.reject(new Error("down"))))),
			);
			expect(Exit.isFailure(failed) && JSON.stringify(failed.cause)).toContain("VendorTransportError");
		}),
	);
});
