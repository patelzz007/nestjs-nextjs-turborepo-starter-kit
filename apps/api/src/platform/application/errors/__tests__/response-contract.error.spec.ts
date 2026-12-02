import { describe, expect, it } from "vitest";
import { z } from "zod";

import { MAX_LOGGED_RESPONSE_ISSUES, MissingResponseContractError, ResponseContractViolationError } from "../response-contract.error";

function violation(schema: z.ZodType, value: object | string): z.ZodError {
	const result = schema.safeParse(value);
	return result.success ? new z.ZodError([]) : result.error;
}

describe("ResponseContractViolationError", () => {
	it("names each failing path, never the value", () => {
		const error = new ResponseContractViolationError("GET /rewards/:id", violation(z.object({ owner: z.object({ email: z.email() }) }), { owner: { email: "not-an-email" } }));

		expect(error.issues).toEqual(["owner.email: Invalid email address"]);
		expect(error.message).not.toContain("not-an-email");
		expect(error.route).toBe("GET /rewards/:id");
	});

	it("names a response that is wrong as a whole as the root", () => {
		const error = new ResponseContractViolationError("GET /health", violation(z.object({ ok: z.boolean() }), "up"));

		expect(error.issues).toEqual(["root: Invalid input: expected object, received string"]);
	});

	it("logs at most the first issues", () => {
		const many = z.object(
			Object.fromEntries(Array.from({ length: MAX_LOGGED_RESPONSE_ISSUES + 2 }, (_unused, index): [string, z.ZodString] => [`field${String(index)}`, z.string()])),
		);

		expect(new ResponseContractViolationError("GET /many", violation(many, {})).issues).toHaveLength(MAX_LOGGED_RESPONSE_ISSUES);
	});
});

describe("MissingResponseContractError", () => {
	it("names the route that has no response contract", () => {
		expect(new MissingResponseContractError("GET /bare").message).toContain("Route GET /bare has no response contract");
	});
});
