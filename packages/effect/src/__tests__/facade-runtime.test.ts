import { Context, Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { FacadeDefect, FacadeRuntime } from "../facade-runtime";
import { toVendorCallFailure, VendorCallFailure } from "../vendor-call-failure";
import { VendorRejectedError, type VendorCallError } from "../vendor-errors";

/** A stand-in service, so the runtime has something to build. */
class Greeting extends Context.Service<Greeting, { readonly word: string }>()("test/Greeting") {}

const GreetingLive = Layer.succeed(Greeting, { word: "hello" });

describe("FacadeRuntime", () => {
	it("resolves with the program's value, built over the layer", async () => {
		const runtime = new FacadeRuntime(GreetingLive);
		const program: Effect.Effect<string, VendorCallError, Greeting> = Effect.gen(function* () {
			const greeting = yield* Greeting;
			return `${greeting.word}, world`;
		});
		await expect(runtime.run(program, toVendorCallFailure)).resolves.toBe("hello, world");
		await runtime.dispose();
	});

	it("rejects with the kit's mapping of a typed failure", async () => {
		const runtime = new FacadeRuntime(GreetingLive);
		const program: Effect.Effect<string, VendorCallError, Greeting> = Effect.fail(new VendorRejectedError({ vendor: "chip", operation: "refund", status: 400, reason: "x" }));
		await expect(runtime.run(program, toVendorCallFailure)).rejects.toBeInstanceOf(VendorCallFailure);
		await runtime.dispose();
	});

	it("rejects with a FacadeDefect when the program dies", async () => {
		const runtime = new FacadeRuntime(GreetingLive);
		const program: Effect.Effect<string, VendorCallError, Greeting> = Effect.die(new Error("invariant broken"));
		const outcome = runtime.run(program, toVendorCallFailure);
		await expect(outcome).rejects.toBeInstanceOf(FacadeDefect);
		await expect(outcome).rejects.toThrow(/An Effect program died: .*invariant broken/su);
		await runtime.dispose();
	});

	it("names its defects", () => {
		expect(new FacadeDefect("boom").name).toBe("FacadeDefect");
	});
});
