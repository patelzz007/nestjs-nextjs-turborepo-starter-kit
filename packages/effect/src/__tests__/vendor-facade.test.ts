import { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { sendJson } from "../send-json";
import { jsonAnswer, scriptedHttpClient } from "../testing/index";
import { VendorCallFailure } from "../vendor-call-failure";
import type { VendorCallError } from "../vendor-errors";
import { VendorFacade } from "../vendor-facade";

/** A one-operation API, the shape every kit's API class has. */
class ThingsApi {
	/** Reads one thing. */
	public getThing(id: string): Effect.Effect<{ readonly id: string }, VendorCallError, HttpClient.HttpClient> {
		return sendJson(HttpClientRequest.get(`https://api.things.test/things/${id}`), z.object({ id: z.string() }), { vendor: "things", operation: "getThing" });
	}
}

describe("VendorFacade", () => {
	it("runs an API program as a Promise and exposes the API for Effect callers", async () => {
		const api = new ThingsApi();
		const facade = new VendorFacade(api, scriptedHttpClient([jsonAnswer({ id: "t_1" })]).layer);
		await expect(facade.run((things) => things.getThing("t_1"))).resolves.toStrictEqual({ id: "t_1" });
		expect(facade.api).toBe(api);
		await facade.dispose();
	});

	it("rejects with a VendorCallFailure, or with the caller's own mapping", async () => {
		const facade = new VendorFacade(new ThingsApi(), scriptedHttpClient([jsonAnswer({}, 404), jsonAnswer({}, 404)]).layer);
		await expect(facade.run((things) => things.getThing("x"))).rejects.toBeInstanceOf(VendorCallFailure);
		await expect(
			facade.runWith(
				(things) => things.getThing("x"),
				(error: VendorCallError) => new RangeError(error._tag),
			),
		).rejects.toStrictEqual(new RangeError("VendorRejectedError"));
		await facade.dispose();
	});
});
