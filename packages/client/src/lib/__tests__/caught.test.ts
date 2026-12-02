import { describe, expect, it } from "vitest";
import { z } from "zod";

import { catchCaught } from "../caught";

describe("catchCaught", () => {
	it("resolves with the promise's own value", async () => {
		await expect(catchCaught(Promise.resolve("ok"), () => "fallback")).resolves.toBe("ok");
	});

	it("hands the handler a typed rejection reason", async () => {
		await expect(catchCaught(Promise.reject(new Error("boom")), (error) => (error instanceof Error ? error.message : "other"))).resolves.toBe("boom");
	});

	it("hands the handler undefined for a reason that isn't a caught value (a symbol)", async () => {
		// Some code rejects with a non-Error; `z.custom` carries the symbol in without a cast.
		const odd = z.custom<Error>(() => true).parse(Symbol("odd"));
		await expect(catchCaught(Promise.reject(odd), (error) => (error === undefined ? "nothing" : "something"))).resolves.toBe("nothing");
	});
});
