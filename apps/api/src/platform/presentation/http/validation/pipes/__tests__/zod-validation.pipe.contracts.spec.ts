import { AJV_STRING_FORMATS, ZodValidationPipe } from "@kit/http";
import { BadRequestException } from "@nestjs/common";
import {
	AdminKybUpdateSchema,
	AdminUserListQuerySchema,
	apiContract,
	AssignRoleToUserSchema,
	isArrayValue,
	isJsonPrimitive,
	isStringPrimitive,
	JsonValueSchema,
	type JsonValue,
} from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { toJSONSchema } from "zod/v4";

import { collectSchemas } from "../../../ajv-warmup";

// The pipe is @kit/http's (tested there). This runs it over this API's own contracts: every format they emit has a
// validator, and their refinements are enforced.

describe("ZodValidationPipe over the API contracts", () => {
	it("validates uuid bodies and coerces the admin user list query, also through apiContract", () => {
		const payload = { userId: "550e8400-e29b-41d4-a716-446655440000", roleId: "550e8400-e29b-41d4-a716-446655440001" };

		expect(new ZodValidationPipe(AssignRoleToUserSchema).transform(payload)).toEqual(payload);
		expect(new ZodValidationPipe(AdminUserListQuerySchema).transform({ page: "1", limit: "20", search: "jane" })).toEqual({ page: 1, limit: 20, search: "jane" });
		expect(new ZodValidationPipe(apiContract.auth.adminUsers.input).transform({ page: "1", limit: "20", sort: "fullName" })).toEqual({ page: 1, limit: 20, sort: "fullName" });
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

	it("refuses a REJECTED / ACTION_REQUIRED KYB decision without a reason, and accepts one with it", () => {
		const pipe = new ZodValidationPipe(AdminKybUpdateSchema);

		for (const kybStatus of ["REJECTED", "ACTION_REQUIRED"]) {
			expect(() => pipe.transform({ kybStatus })).toThrow(BadRequestException);
			expect(pipe.transform({ kybStatus, kybFields: { rejectionReason: "Upload a readable SSM certificate." } })).toMatchObject({ kybStatus });
		}
	});

	it("enforces exactly one of token / backupCode on POS redemption bodies", () => {
		const pipe = new ZodValidationPipe(apiContract.integration.validateRedemption.input);

		expect(() => pipe.transform({ token: "t".repeat(32), backupCode: "ABCD2345" })).toThrow(BadRequestException);
		expect(pipe.transform({ backupCode: "ABCD2345" })).toEqual({ backupCode: "ABCD2345" });
	});
});
