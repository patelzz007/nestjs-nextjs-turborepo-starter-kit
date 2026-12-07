import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { z } from "zod";

import { jsonAnswer, scriptedHttpClient } from "../testing/index";
import { errorForStatus, MAX_REASON_LENGTH, retryAfterMs, sendJson, sendWithoutBody, withJsonBody, withQuery } from "../send-json";
import { VendorRateLimitedError, VendorRejectedError, VendorResponseInvalidError, VendorServerError, VendorTransportError, type VendorCallError } from "../vendor-errors";

const CONTEXT = { vendor: "chip", operation: "createPurchase" };
const PurchaseSchema = z.object({ id: z.string(), amount: z.number() });
const NOW = Date.UTC(2026, 11, 4, 10, 0, 0);

/** The reason of an unreadable-answer error, or "" for any other kind (so a wrong kind fails the assertion). */
function invalidReason(error: VendorCallError): string {
	return error._tag === "VendorResponseInvalidError" ? error.reason : "";
}

describe("retryAfterMs", () => {
	it.each<[string, string | undefined, number | null]>([
		["absent", undefined, null],
		["whole seconds", "3", 3000],
		["seconds with spaces", " 2 ", 2000],
		["an HTTP date in the future", new Date(NOW + 5000).toUTCString(), 5000],
		["an HTTP date in the past", new Date(NOW - 5000).toUTCString(), 0],
		["unreadable", "soon", null],
	])("reads %s", (_what, header, expected) => {
		expect(retryAfterMs(header, NOW)).toBe(expected);
	});
});

describe("errorForStatus", () => {
	const answer = { body: "nope", retryAfter: undefined, now: NOW };

	it("is null for a success", () => {
		expect(errorForStatus(201, answer, CONTEXT)).toBeNull();
	});

	it("is a rate limit for 429, with the Retry-After", () => {
		expect(errorForStatus(429, { ...answer, retryAfter: "4" }, CONTEXT)).toEqual(new VendorRateLimitedError({ ...CONTEXT, retryAfterMs: 4000 }));
	});

	it("is a server error for 5xx", () => {
		expect(errorForStatus(503, answer, CONTEXT)).toEqual(new VendorServerError({ ...CONTEXT, status: 503 }));
	});

	it("is a refusal for any other status, keeping only the start of the body", () => {
		const long = "x".repeat(MAX_REASON_LENGTH + 50);
		expect(errorForStatus(404, { ...answer, body: long }, CONTEXT)).toEqual(new VendorRejectedError({ ...CONTEXT, status: 404, reason: "x".repeat(MAX_REASON_LENGTH) }));
	});
});

describe("sendJson", () => {
	const request = HttpClientRequest.get("https://api.example.test/purchases/p_1");

	it.effect("reads a JSON answer through the schema", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer({ id: "p_1", amount: 1000, extra: true })]);
			const purchase = yield* sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(script.layer));
			expect(purchase).toEqual({ id: "p_1", amount: 1000 });
			expect(script.requests).toMatchObject([{ method: "GET", url: "https://api.example.test/purchases/p_1", body: null }]);
		}),
	);

	it.effect("fails with an unreadable-answer error when the body is not JSON", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([{ kind: "response", status: 200, body: "<html>maintenance</html>" }]);
			const error = yield* Effect.flip(sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(script.layer)));
			expect(error).toEqual(new VendorResponseInvalidError({ ...CONTEXT, reason: "the answer is not JSON" }));
		}),
	);

	it.effect("fails with the schema's issues when the JSON has the wrong shape", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer({ id: 7 })]);
			const error = yield* Effect.flip(sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(script.layer)));
			expect(error).toBeInstanceOf(VendorResponseInvalidError);
			expect(invalidReason(error)).toContain("id: ");
			expect(invalidReason(error)).toContain("amount: ");
		}),
	);

	it.effect("names the root when the whole answer has the wrong shape", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer([1, 2])]);
			const error = yield* Effect.flip(sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(script.layer)));
			expect(invalidReason(error)).toContain("(root): ");
		}),
	);

	it.effect("fails with the status's error kind on a non-2xx answer", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer({ message: "amount too small" }, 422)]);
			const error = yield* Effect.flip(sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(script.layer)));
			expect(error).toEqual(new VendorRejectedError({ ...CONTEXT, status: 422, reason: '{"message":"amount too small"}' }));
		}),
	);

	it.effect("reads a rate limit's Retry-After header", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([{ kind: "response", status: 429, body: "", headers: { "retry-after": "7" } }]);
			const error = yield* Effect.flip(sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(script.layer)));
			expect(error).toEqual(new VendorRateLimitedError({ ...CONTEXT, retryAfterMs: 7000 }));
		}),
	);

	it.effect("fails with a transport error when no answer arrives", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([{ kind: "transport-failure", description: "ECONNRESET" }]);
			const error = yield* Effect.flip(sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(script.layer)));
			expect(error).toEqual(new VendorTransportError({ ...CONTEXT, reason: "TransportError" }));
		}),
	);

	it.effect("fails with a transport error when the body cannot be read", () =>
		Effect.gen(function* () {
			const broken = new ReadableStream<Uint8Array>({
				start(controller: ReadableStreamDefaultController<Uint8Array>): void {
					controller.error(new Error("socket closed mid-body"));
				},
			});
			const client = HttpClient.make((sent: HttpClientRequest.HttpClientRequest) => Effect.succeed(HttpClientResponse.fromWeb(sent, new Response(broken, { status: 200 }))));
			const error = yield* Effect.flip(sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, client))));
			expect(error).toEqual(new VendorTransportError({ ...CONTEXT, reason: "DecodeError" }));
		}),
	);
});

describe("sendWithoutBody", () => {
	const request = HttpClientRequest.delete("https://api.example.test/webhooks/w_1");

	it.effect("succeeds on a 2xx answer without reading a schema", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([{ kind: "response", status: 204, body: "" }]);
			yield* sendWithoutBody(request, CONTEXT).pipe(Effect.provide(script.layer));
			expect(script.requests).toHaveLength(1);
		}),
	);

	it.effect("fails like sendJson on a non-2xx answer", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([{ kind: "response", status: 500, body: "" }]);
			const error = yield* Effect.flip(sendWithoutBody(request, CONTEXT).pipe(Effect.provide(script.layer)));
			expect(error).toEqual(new VendorServerError({ ...CONTEXT, status: 500 }));
		}),
	);
});

describe("withJsonBody", () => {
	it.effect("sends the value as JSON text with its content type", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer({ id: "p_2", amount: 5 })]);
			const request = withJsonBody(HttpClientRequest.post("https://api.example.test/purchases"), { amount: 5, currency: "MYR" });
			yield* sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(script.layer));
			expect(script.requests).toMatchObject([{ method: "POST", url: "https://api.example.test/purchases", body: '{"amount":5,"currency":"MYR"}' }]);
			expect(script.requests.at(0)?.headers["content-type"]).toBe("application/json");
		}),
	);
});

describe("withQuery", () => {
	it.effect("writes every present value as text, repeats array values, and leaves absent ones out", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer({ id: "p_3", amount: 1 })]);
			const request = withQuery(HttpClientRequest.get("https://api.example.test/charges"), {
				per_page: 50,
				recurring: true,
				status: "succeeded",
				cursor: undefined,
				search: null,
				"location_ids[]": ["l1", undefined, "l2"],
			});
			yield* sendJson(request, PurchaseSchema, CONTEXT).pipe(Effect.provide(script.layer));
			expect(script.requests.at(0)?.url).toBe("https://api.example.test/charges?per_page=50&recurring=true&status=succeeded&location_ids%5B%5D=l1&location_ids%5B%5D=l2");
		}),
	);
});
