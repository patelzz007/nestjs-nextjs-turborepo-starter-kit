import type { JsonValue } from "@kit/core/contracts";
import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { AJV_STRING_FORMATS, ZodValidationPipe } from "../zod-validation.pipe";

const ValidationErrorBodySchema = z.object({
	message: z.string(),
	errors: z.array(z.object({ path: z.string(), message: z.string() })),
});

const TestSchema = z
	.object({
		email: z.email(),
		password: z.string().min(8),
	})
	.strict();

/** A rule JSON Schema cannot express: a reason is required when the status is REJECTED. */
const DecisionSchema = z
	.object({ status: z.enum(["APPROVED", "REJECTED"]), reason: z.string().min(1).optional() })
	.strict()
	.refine((value): boolean => value.status !== "REJECTED" || value.reason !== undefined, { error: "A reason is required", path: ["reason"] });

/** The validation body a refused request carries. */
function refusal(run: () => JsonValue): z.output<typeof ValidationErrorBodySchema> {
	try {
		run();
	} catch (error) {
		if (error instanceof BadRequestException) {
			return ValidationErrorBodySchema.parse(error.getResponse());
		}
		throw error;
	}
	throw new Error("Expected the pipe to refuse the value");
}

describe("ZodValidationPipe (compiled ajv)", () => {
	it("passes a valid payload through unchanged", () => {
		const payload = { email: "admin@example.com", password: "hunter2!" };

		expect(new ZodValidationPipe(TestSchema).transform(payload)).toEqual(payload);
	});

	it("rejects an invalid payload with the structured { message, errors } shape", () => {
		const body = refusal(() => new ZodValidationPipe(TestSchema).transform({ email: "not-an-email", password: "short" }));

		expect(body.message).toBe("Validation failed");
		expect(body.errors.map((issue) => issue.path)).toEqual(expect.arrayContaining(["email", "password"]));
	});

	it("names the root when the whole value is wrong, and rejects unknown keys on a .strict() schema", () => {
		expect(refusal(() => new ZodValidationPipe(TestSchema).transform("not an object")).errors.map((issue) => issue.path)).toEqual(["root"]);
		expect(() => new ZodValidationPipe(TestSchema).transform({ email: "a@b.com", password: "longenough", extra: 1 })).toThrow(BadRequestException);
	});

	it("coerces query-string values and checks uuid and uri formats exactly like Zod", () => {
		const pipe = new ZodValidationPipe(z.object({ page: z.coerce.number().int(), id: z.uuid(), href: z.url() }).strict());
		const id = "550e8400-e29b-41d4-a716-446655440000";

		expect(pipe.transform({ page: "2", id, href: "https://example.com/a?b=c" })).toEqual({ page: 2, id, href: "https://example.com/a?b=c" });
		expect(() => pipe.transform({ page: "2", id: "nope", href: "https://example.com" })).toThrow(BadRequestException);
		expect(() => pipe.transform({ page: "2", id, href: "not a url" })).toThrow(BadRequestException);
		expect(Object.keys(AJV_STRING_FORMATS)).toEqual(["email", "uuid", "uri"]);
	});

	it("compiles a schema ahead of the first request (warmup) and validates with it after", () => {
		const schema = z.object({ code: z.string().length(4) }).strict();

		ZodValidationPipe.warmup(schema);

		expect(new ZodValidationPipe(schema).transform({ code: "ABCD" })).toEqual({ code: "ABCD" });
	});

	it("reuses one compiled validator per schema", () => {
		const pipe = new ZodValidationPipe(TestSchema);
		const payload = { email: "admin@example.com", password: "hunter2!" };

		expect(pipe.transform(payload)).toEqual(new ZodValidationPipe(TestSchema).transform(payload));
	});
});

/** The messages the Ajv check answers `value` with (the request must fail it). */
function ajvMessages(schema: z.ZodType, value: JsonValue): readonly string[] {
	return refusal(() => new ZodValidationPipe(schema, { engine: "ajv" }).transform(value)).errors.map((issue) => issue.message);
}

describe("ZodValidationPipe Ajv messages", () => {
	it("names the allowed values of an enum", () => {
		expect(ajvMessages(z.object({ role: z.enum(["ADMIN", "MEMBER"]) }), { role: "OWNER" })).toEqual(["Field 'role' must be one of: ADMIN, MEMBER"]);
	});

	it("names the bounds a value broke", () => {
		expect(ajvMessages(z.object({ name: z.string().max(3), age: z.number().min(18) }), { name: "Alexander", age: 9 })).toEqual([
			"Field 'name' must be at most 3 characters",
			"Field 'age' must be at least 18",
		]);
	});

	it("names every type a nullable field accepts, never 'unknown'", () => {
		expect(ajvMessages(z.object({ nickname: z.string().nullable() }), { nickname: { first: "Al" } })).toEqual(["Field 'nickname' must be of type string or null"]);
	});

	it("names a missing field, a broken pattern, a bad format, an unknown property and a type", () => {
		expect(
			ajvMessages(z.object({ name: z.string(), code: z.string().regex(/^[A-Z]{3}$/u), mail: z.email(), age: z.number().max(99) }).strict(), {
				code: "ab",
				mail: "x",
				age: 120,
				extra: true,
			}),
		).toEqual([
			"Field 'name' is required",
			"Field 'root' has unknown properties: extra",
			"Field 'code' does not match the required pattern",
			// z.email() emits both a pattern and the email format.
			"Field 'mail' does not match the required pattern",
			"Field 'mail' must be a valid email",
			"Field 'age' must be at most 99",
		]);
		expect(ajvMessages(z.object({ count: z.number() }), { count: "many" })).toEqual(["Field 'count' must be of type number"]);
		expect(ajvMessages(z.object({ name: z.string().min(2) }), { name: "A" })).toEqual(["Field 'name' must be at least 2 characters"]);
	});

	it("answers Ajv's own message for a rule it has no wording of its own for", () => {
		expect(ajvMessages(z.object({ tags: z.array(z.string()).min(1) }), { tags: [] })).toEqual(["must NOT have fewer than 1 items"]);
	});
});

describe("ZodValidationPipe engines", () => {
	it("the Ajv-only engine skips a refinement; ajv+zod (the default) enforces it", () => {
		const rejectedWithoutReason = { status: "REJECTED" };

		expect(new ZodValidationPipe(DecisionSchema, { engine: "ajv" }).transform(rejectedWithoutReason)).toEqual(rejectedWithoutReason);
		expect(() => new ZodValidationPipe(DecisionSchema).transform(rejectedWithoutReason)).toThrow(BadRequestException);
		expect(new ZodValidationPipe(DecisionSchema).transform({ status: "REJECTED", reason: "Unreadable" })).toEqual({ status: "REJECTED", reason: "Unreadable" });
	});

	it("the zod engine parses alone, naming each issue's path", () => {
		const pipe = new ZodValidationPipe(DecisionSchema, { engine: "zod" });

		expect(pipe.transform({ status: "APPROVED" })).toEqual({ status: "APPROVED" });
		expect(refusal(() => pipe.transform({ status: "REJECTED" })).errors).toEqual([expect.objectContaining({ path: "reason", message: "A reason is required" })]);
		expect(refusal(() => pipe.transform("not an object")).errors).toEqual([expect.objectContaining({ path: "root" })]);
	});

	it("hands the handler the schema's parsed output (trim, canonical lower-cased email), and refuses what fails only after a transform", () => {
		const schema = z.object({ name: z.string().trim().min(2), email: z.email().toLowerCase() });

		expect(new ZodValidationPipe(schema).transform({ name: "  Jack  ", email: "Jack@Example.COM" })).toEqual({ name: "Jack", email: "jack@example.com" });
		expect(() => new ZodValidationPipe(schema).transform({ name: "   ", email: "a@b.co" })).toThrow(BadRequestException);
	});
});
