import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HttpBody, HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http";

import { jsonAnswer, scriptedHttpClient } from "../scripted-http-client";

/** Sends one request through the scripted client and yields the response. */
function send(request: HttpClientRequest.HttpClientRequest): Effect.Effect<HttpClientResponse.HttpClientResponse, Error, HttpClient.HttpClient> {
	return Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient;
		return yield* client.execute(request);
	});
}

describe("scriptedHttpClient", () => {
	it.effect("answers in order and records each request", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer({ n: 1 }), jsonAnswer({ n: 2 }, 201)]);
			const first = yield* send(HttpClientRequest.get("https://x.test/a")).pipe(Effect.provide(script.layer));
			const second = yield* send(HttpClientRequest.bodyText(HttpClientRequest.post("https://x.test/b"), "hi")).pipe(Effect.provide(script.layer));
			expect([first.status, second.status]).toEqual([200, 201]);
			expect(yield* second.text).toBe('{"n":2}');
			expect(script.requests).toMatchObject([
				{ method: "GET", url: "https://x.test/a", body: null },
				{ method: "POST", url: "https://x.test/b", body: "hi" },
			]);
			expect(script.requests.at(1)?.headers["content-type"]).toBe("text/plain");
		}),
	);

	it.effect("records a body that is not text by its kind", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer({})]);
			const form = new FormData();
			form.set("a", "b");
			yield* send(HttpClientRequest.setBody(HttpClientRequest.post("https://x.test/form"), HttpBody.formData(form))).pipe(Effect.provide(script.layer));
			expect(script.requests.at(0)?.body).toBe("<FormData body>");
		}),
	);

	it.effect("fails a request the script does not cover, naming it", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([]);
			const error = yield* Effect.flip(send(HttpClientRequest.get("https://x.test/extra")).pipe(Effect.provide(script.layer)));
			expect(String(error)).toContain("unscripted request: GET https://x.test/extra");
		}),
	);

	it.effect("plays a scripted transport failure", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([{ kind: "transport-failure", description: "ECONNREFUSED" }]);
			const error = yield* Effect.flip(send(HttpClientRequest.get("https://x.test/down")).pipe(Effect.provide(script.layer)));
			expect(String(error)).toContain("ECONNREFUSED");
		}),
	);

	it.effect("answers a no-content status with no body", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([{ kind: "response", status: 204, body: "ignored" }]);
			const response = yield* send(HttpClientRequest.delete("https://x.test/c")).pipe(Effect.provide(script.layer));
			expect(response.status).toBe(204);
			expect(yield* response.text).toBe("");
		}),
	);

	it("builds a JSON answer, 200 unless told otherwise", () => {
		expect(jsonAnswer({ a: 1 })).toEqual({ kind: "response", status: 200, body: '{"a":1}', headers: { "content-type": "application/json" } });
		expect(jsonAnswer({ a: 1 }, 404)).toMatchObject({ status: 404 });
	});
});
