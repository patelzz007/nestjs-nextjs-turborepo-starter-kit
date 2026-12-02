import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
import { describe, expect, it } from "vitest";

import {
	AdminKybUpdateSchema,
	AssignRoleToUserSchema,
	AdminUserListQuerySchema,
	apiContract,
	isArrayValue,
	isJsonPrimitive,
	isStringPrimitive,
	JsonValueSchema,
	type JsonValue,
} from "@workspace/shared";
import { toJSONSchema } from "zod/v4";

import { collectSchemas } from "../../../ajv-warmup";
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

describe("ZodValidationPipe (compiled ajv)", () => {
	it("passes a valid payload through unchanged", () => {
		const pipe = new ZodValidationPipe(TestSchema);
		const payload = { email: "admin@example.com", password: "hunter2!" };

		expect(pipe.transform(payload)).toEqual(payload);
	});

	it("rejects an invalid payload with the structured { message, errors } shape", () => {
		const pipe = new ZodValidationPipe(TestSchema);

		try {
			pipe.transform({ email: "not-an-email", password: "short" });
			throw new Error("Expected transform to throw");
		} catch (error) {
			expect(error).toBeInstanceOf(BadRequestException);
			if (!(error instanceof BadRequestException)) {
				throw error;
			}
			const body = ValidationErrorBodySchema.parse(error.getResponse());
			expect(body.message).toBe("Validation failed");
			expect(body.errors.length).toBeGreaterThan(0);
			expect(body.errors.map((issue) => issue.path)).toEqual(expect.arrayContaining(["email", "password"]));
		}
	});

	it("rejects unknown keys on a .strict() schema", () => {
		const pipe = new ZodValidationPipe(TestSchema);

		try {
			pipe.transform({ email: "a@b.com", password: "longenough", extra: 1 });
			throw new Error("Expected transform to throw");
		} catch (error) {
			expect(error).toBeInstanceOf(BadRequestException);
		}
	});

	it("validates uuid format from z.uuid() schemas", () => {
		const pipe = new ZodValidationPipe(AssignRoleToUserSchema);
		const payload = { userId: "550e8400-e29b-41d4-a716-446655440000", roleId: "550e8400-e29b-41d4-a716-446655440001" };

		expect(pipe.transform(payload)).toEqual(payload);
	});

	it("accepts admin user list query with sort and search", () => {
		const pipe = new ZodValidationPipe(AdminUserListQuerySchema);

		expect(pipe.transform({ page: "1", limit: "20", sort: "fullName" })).toEqual({ page: 1, limit: 20, sort: "fullName" });
		expect(pipe.transform({ page: "1", limit: "20", search: "jane" })).toEqual({ page: 1, limit: 20, search: "jane" });
	});

	it("accepts admin user list query through apiContract input", () => {
		const pipe = new ZodValidationPipe(apiContract.auth.adminUsers.input);

		expect(pipe.transform({ page: "1", limit: "20", sort: "fullName" })).toEqual({ page: 1, limit: 20, sort: "fullName" });
	});

	it("enforces the uri format from z.url() exactly like Zod (it is not skipped)", () => {
		const pipe = new ZodValidationPipe(z.object({ href: z.url() }).strict());

		expect(pipe.transform({ href: "https://example.com/invite?token=abc" })).toEqual({ href: "https://example.com/invite?token=abc" });
		expect(() => pipe.transform({ href: "not a url" })).toThrow(BadRequestException);
	});

	it("has a registered validator for every JSON Schema format the apiContract emits", () => {
		const emitted = new Set<string>();
		const collectFormats = (node: JsonValue): void => {
			if (isArrayValue(node)) {
				node.forEach(collectFormats);
				return;
			}
			if (isJsonPrimitive(node)) {
				return;
			}
			const format = node.format;
			if (isStringPrimitive(format)) {
				emitted.add(format);
			}
			Object.values(node).forEach(collectFormats);
		};
		for (const schema of collectSchemas(apiContract)) {
			const converted = JsonValueSchema.safeParse(toJSONSchema(schema, { unrepresentable: "any" }));
			if (converted.success) {
				collectFormats(converted.data);
			}
		}

		expect(emitted.size).toBeGreaterThan(0);
		expect([...emitted].filter((format: string): boolean => !(format in AJV_STRING_FORMATS))).toEqual([]);
	});
});

/** The messages the Ajv check answers `value` with (the request must fail it). */
function ajvMessages(schema: z.ZodType, value: JsonValue): readonly string[] {
	try {
		new ZodValidationPipe(schema, { engine: "ajv" }).transform(value);
	} catch (error) {
		if (error instanceof BadRequestException) {
			return ValidationErrorBodySchema.parse(error.getResponse()).errors.map((issue) => issue.message);
		}
		throw error;
	}
	throw new Error("Expected the Ajv check to refuse the value");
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

	it("answers Ajv's own message for a rule it has no wording of its own for", () => {
		expect(ajvMessages(z.object({ tags: z.array(z.string()).min(1) }), { tags: [] })).toEqual(["must NOT have fewer than 1 items"]);
	});
});

describe('ZodValidationPipe ("ajv+zod" engine) — refinements JSON Schema cannot express', () => {
	it("the Ajv-only engine skips a refinement; ajv+zod enforces it", () => {
		const rejectedNeedsReason = { kybStatus: "REJECTED" };

		expect(new ZodValidationPipe(AdminKybUpdateSchema, { engine: "ajv" }).transform(rejectedNeedsReason)).toEqual(rejectedNeedsReason);
		expect(() => new ZodValidationPipe(AdminKybUpdateSchema, { engine: "ajv+zod" }).transform(rejectedNeedsReason)).toThrow(BadRequestException);
	});

	it("the API refuses a REJECTED / ACTION_REQUIRED KYB decision without a reason, and accepts one with it", () => {
		const pipe = new ZodValidationPipe(AdminKybUpdateSchema, { engine: "ajv+zod" });

		for (const kybStatus of ["REJECTED", "ACTION_REQUIRED"]) {
			expect(() => pipe.transform({ kybStatus })).toThrow(BadRequestException);
			expect(pipe.transform({ kybStatus, kybFields: { rejectionReason: "Upload a readable SSM certificate." } })).toMatchObject({ kybStatus });
		}
	});

	it("enforces exactly one of token / backupCode on POS redemption bodies", () => {
		const pipe = new ZodValidationPipe(apiContract.integration.validateRedemption.input, { engine: "ajv+zod" });

		expect(() => pipe.transform({ token: "t".repeat(32), backupCode: "ABCD2345" })).toThrow(BadRequestException);
		expect(pipe.transform({ backupCode: "ABCD2345" })).toEqual({ backupCode: "ABCD2345" });
	});
});

describe("ZodValidationPipe default engine — the handler receives the schema's parsed output", () => {
	it("applies transforms the JSON Schema cannot express (trim, canonical lower-cased email)", () => {
		const schema = z.object({ name: z.string().trim().min(2), email: z.email().toLowerCase() });
		const parsed = new ZodValidationPipe(schema).transform({ name: "  Jack  ", email: "Jack@Example.COM" });

		expect(parsed).toEqual({ name: "Jack", email: "jack@example.com" });
	});

	it("rejects a value that only fails after a transform (a blank name once trimmed)", () => {
		const schema = z.object({ name: z.string().trim().min(2) });

		expect(() => new ZodValidationPipe(schema).transform({ name: "   " })).toThrow(BadRequestException);
	});

	it("enforces refinements without any per-route opt-in", () => {
		const rejectedWithoutReason = { kybStatus: "REJECTED" };

		expect(() => new ZodValidationPipe(AdminKybUpdateSchema).transform(rejectedWithoutReason)).toThrow(BadRequestException);
	});
});
