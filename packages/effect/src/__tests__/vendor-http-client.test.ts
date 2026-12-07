import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";

import { sendJson } from "../send-json";
import { jsonAnswer, scriptedHttpClient } from "../testing/index";
import { forVendor, vendorHttpClientLayer } from "../vendor-http-client";

const CONTEXT = { vendor: "resend", operation: "getEmail" };

describe("forVendor", () => {
	it.effect("sends every request to the vendor's base URL with its fixed headers", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer({ id: "e_1" })]);
			const layer = forVendor(script.layer, { baseUrl: "https://api.resend.test", headers: { authorization: "Bearer re_test", "x-api-version": "2" } });
			yield* sendJson(HttpClientRequest.get("/emails/e_1"), z.object({ id: z.string() }), CONTEXT).pipe(Effect.provide(layer));
			expect(script.requests).toEqual([
				{ method: "GET", url: "https://api.resend.test/emails/e_1", headers: { authorization: "Bearer re_test", "x-api-version": "2" }, body: null },
			]);
		}),
	);
});

describe("vendorHttpClientLayer", () => {
	it("builds the production layer (Node's undici client, shaped for the vendor) without calling anyone", () => {
		expect(Layer.isLayer(vendorHttpClientLayer({ baseUrl: "https://api.resend.test", headers: {} }))).toBe(true);
	});
});
