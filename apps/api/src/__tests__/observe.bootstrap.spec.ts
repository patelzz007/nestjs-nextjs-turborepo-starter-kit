import { describe, expect, it, vi } from "vitest";

/** An `@nestjs/observe` build that answers no instrument (the guard's case); every other call is the real package. */
vi.mock(import("@nestjs/observe"), async (importOriginal) => {
	const actual = await importOriginal();
	return { ...actual, createObserveModule: (): ReturnType<typeof actual.createObserveModule> => ({ ...actual.createObserveModule(), ObserveInstrument: undefined }) };
});

describe("bootstrapObserve", () => {
	it("refuses an @nestjs/observe build that provides no instrument", async () => {
		const { bootstrapObserve } = await import("../observe.bootstrap");

		expect(() => bootstrapObserve({ appKey: "key", appSecret: "secret", serviceId: "api" })).toThrow("@nestjs/observe did not provide ObserveInstrument");
	});
});
