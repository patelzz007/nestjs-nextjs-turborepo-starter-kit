import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";
import { z } from "zod";

import { jsonAnswer, scriptedHttpClient } from "../testing/index";
import { VendorApi } from "../vendor-api";
import { VendorCallOptionsSchema } from "../vendor-call-options";
import type { VendorCallError } from "../vendor-errors";

/** A two-operation API over the base. */
class ThingsApi extends VendorApi {
	public constructor() {
		super("things", VendorCallOptionsSchema.parse({ retry: { attempts: 1, baseDelayMs: 1 } }));
	}

	public getThing(id: string): Effect.Effect<{ readonly id: string }, VendorCallError, HttpClient.HttpClient> {
		return this.json("getThing", HttpClientRequest.get(`https://api.things.test/things/${id}`), z.object({ id: z.string() }));
	}

	public deleteThing(id: string): Effect.Effect<void, VendorCallError, HttpClient.HttpClient> {
		return this.acknowledged("deleteThing", HttpClientRequest.make("DELETE")(`https://api.things.test/things/${id}`));
	}

	public thingList(): Effect.Effect<string, VendorCallError, HttpClient.HttpClient> {
		return this.text("thingList", HttpClientRequest.get("https://api.things.test/things.txt"));
	}
}

describe("VendorApi", () => {
	// Live clock: the 1 ms back-off really elapses (the test clock would hold the retry until adjusted).
	it.live("reads an answer through the schema, retrying a server error under the policy", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([jsonAnswer({}, 503), jsonAnswer({ id: "t_1" })]);
			expect(yield* new ThingsApi().getThing("t_1").pipe(Effect.provide(script.layer))).toStrictEqual({ id: "t_1" });
			expect(script.requests).toHaveLength(2);
		}),
	);

	it.effect("acknowledges a call without reading its body, and names the vendor and operation in a failure", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([{ kind: "response", status: 204, body: "" }, jsonAnswer({ error: "gone" }, 404)]);
			const api = new ThingsApi();
			yield* api.deleteThing("t_1").pipe(Effect.provide(script.layer));
			const failure = yield* Effect.flip(api.deleteThing("t_2").pipe(Effect.provide(script.layer)));
			expect(failure).toMatchObject({ _tag: "VendorRejectedError", vendor: "things", operation: "deleteThing", status: 404 });
		}),
	);

	it.effect("reads a plain-text answer as it is, and fails a refused one like any call", () =>
		Effect.gen(function* () {
			const script = scriptedHttpClient([
				{ kind: "response", status: 200, body: "A:1\nB:2" },
				{ kind: "response", status: 403, body: "no" },
			]);
			const api = new ThingsApi();
			expect(yield* api.thingList().pipe(Effect.provide(script.layer))).toBe("A:1\nB:2");
			expect(yield* Effect.flip(api.thingList().pipe(Effect.provide(script.layer)))).toMatchObject({ _tag: "VendorRejectedError", operation: "thingList", status: 403 });
		}),
	);
});
