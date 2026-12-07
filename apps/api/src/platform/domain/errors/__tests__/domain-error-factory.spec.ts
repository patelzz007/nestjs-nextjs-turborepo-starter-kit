import { describe, expect, it } from "vitest";

import { DomainError } from "../domain-error";
import { domainError } from "../domain-error-factory";

class SampleNotFoundError extends domainError("NOT_FOUND", "The sample was not found") {}
class SampleConflictError extends domainError("CONFLICT", "The sample changed meanwhile") {}

describe("domainError (A-10: one-line fixed-message errors)", () => {
	it("makes an error with the fixed code, message and no details", () => {
		const error = new SampleNotFoundError();
		expect(error.code).toBe("NOT_FOUND");
		expect(error.message).toBe("The sample was not found");
		expect(error.details).toEqual({});
	});

	it("keeps each error its own class: name, instanceof, and no cross-matching", () => {
		const error = new SampleNotFoundError();
		expect(error.name).toBe("SampleNotFoundError");
		expect(error).toBeInstanceOf(SampleNotFoundError);
		expect(error).toBeInstanceOf(DomainError);
		expect(error).toBeInstanceOf(Error);
		expect(error).not.toBeInstanceOf(SampleConflictError);
	});

	it("keeps the code's literal type, so narrowing on it still works", () => {
		const code: "NOT_FOUND" = new SampleNotFoundError().code;
		expect(code).toBe("NOT_FOUND");
	});

	it("gives every call its own base class, so two errors never share one", () => {
		expect(Object.getPrototypeOf(SampleNotFoundError)).not.toBe(Object.getPrototypeOf(SampleConflictError));
	});
});
