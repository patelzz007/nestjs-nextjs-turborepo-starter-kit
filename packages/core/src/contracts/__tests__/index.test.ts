import { describe, expect, it, vi } from "vitest";

import { caughtValueError, caughtValueMessage, CaughtValueSchema, epochMs, EpochMsSchema, JsonObjectSchema, JsonRecordSchema, JsonValueSchema, nowEpochMs } from "../index";

describe("EpochMs", () => {
	it("accepts whole non-negative milliseconds and refuses anything else", () => {
		expect(EpochMsSchema.safeParse(0).success).toBe(true);
		expect(EpochMsSchema.safeParse(-1).success).toBe(false);
		expect(EpochMsSchema.safeParse(1.5).success).toBe(false);
		expect(EpochMsSchema.safeParse("2026-12-03T00:00:00Z").success).toBe(false);
	});

	it("rounds a computed number to the millisecond, and stamps now from the clock", () => {
		expect(epochMs(1_000.4)).toBe(1_000);
		expect(epochMs(1_000.5)).toBe(1_001);
		vi.useFakeTimers({ now: 1_796_256_000_000 });
		expect(nowEpochMs()).toBe(1_796_256_000_000);
		vi.useRealTimers();
	});
});

describe("the JSON schemas", () => {
	it("accept any JSON value, nested to any depth, and refuse what JSON cannot hold", () => {
		const nested = { a: [1, "two", true, null, { b: { c: [] } }] };
		expect(JsonValueSchema.parse(nested)).toStrictEqual(nested);
		expect(JsonObjectSchema.safeParse({ x: 1 }).success).toBe(true);
		expect(JsonObjectSchema.safeParse([1]).success).toBe(false);
		expect(JsonRecordSchema.safeParse({ y: [null] }).success).toBe(true);
		expect(JsonValueSchema.safeParse(undefined).success).toBe(false);
		expect(JsonValueSchema.safeParse(() => 1).success).toBe(false);
	});
});

describe("caught values", () => {
	it("recognise an Error, undefined and any JSON value", () => {
		expect(CaughtValueSchema.safeParse(new Error("x")).success).toBe(true);
		expect(CaughtValueSchema.safeParse(undefined).success).toBe(true);
		expect(CaughtValueSchema.safeParse({ code: 1 }).success).toBe(true);
		expect(CaughtValueSchema.safeParse(Symbol("s")).success).toBe(false);
	});

	it("name an Error by its message, undefined as such, a primitive as its text and anything else as JSON", () => {
		expect(caughtValueMessage(new Error("boom"))).toBe("boom");
		expect(caughtValueMessage(undefined)).toBe("undefined");
		expect(caughtValueMessage("thrown text")).toBe("thrown text");
		expect(caughtValueMessage(42)).toBe("42");
		expect(caughtValueMessage({ code: "E1" })).toBe('{"code":"E1"}');
	});

	it("keep an Error as itself and wrap anything else in one", () => {
		const error = new Error("kept");
		expect(caughtValueError(error)).toBe(error);
		expect(caughtValueError("plain")).toStrictEqual(new Error("plain"));
	});
});
