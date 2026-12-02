// A caught value as a log line says it: an Error's message, a thrown primitive as its text, nothing as "undefined",
// and anything else (a plain object a library rejected with) as JSON; and the catch-side narrowing every caller
// uses, where a value the schema does not recognise arrives as undefined; and the same value as an Error for a cause.
import { describe, expect, it } from "vitest";

import { CaughtValueSchema, caughtValueError, caughtValueMessage } from "../caught-error";

describe("caughtValueMessage", () => {
	it.each([
		["an Error", new Error("connection reset"), "connection reset"],
		["a thrown string", "timeout", "timeout"],
		["a thrown number", 503, "503"],
		["a thrown boolean", false, "false"],
		["null", null, "null"],
		["nothing", undefined, "undefined"],
		["a plain object", { code: "E_RATE", message: "slow down" }, '{"code":"E_RATE","message":"slow down"}'],
	])("says %s", (_case, value, message) => {
		expect(caughtValueMessage(value)).toBe(message);
	});

	it("reads a value the schema does not recognise as undefined", () => {
		expect(caughtValueMessage(CaughtValueSchema.safeParse(Symbol("odd")).data)).toBe("undefined");
		expect(caughtValueMessage(CaughtValueSchema.safeParse(new Error("kept")).data)).toBe("kept");
	});
});

describe("caughtValueError", () => {
	it("keeps an Error as itself and wraps anything else in one carrying its message", () => {
		const original = new Error("connection reset");
		expect(caughtValueError(CaughtValueSchema.safeParse(original).data)).toBe(original);
		const wrapped = caughtValueError(CaughtValueSchema.safeParse("timeout").data);
		expect(wrapped).toBeInstanceOf(Error);
		expect(wrapped.message).toBe("timeout");
	});
});
