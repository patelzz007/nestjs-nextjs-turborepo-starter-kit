import { z } from "zod";
import { describe, expect, it } from "vitest";

import { ZodValidationPipe } from "@kit/http";

// How nullable unions become type lists: @kit/http's json-schema-nullable tests. Here: the pipe that relies on it.
describe("ZodValidationPipe with nullable fields", () => {
	const Schema = z
		.object({
			dueAt: z.number().int().nullable(),
			startAt: z.number().int().nullable().default(null),
			title: z.string().nullable(),
			flag: z.boolean().nullable(),
			limit: z.number().int(),
		})
		.strict();

	it("keeps an explicit or defaulted null as null instead of coercing it to 0, '' or false", () => {
		const pipe = new ZodValidationPipe(Schema);

		expect(pipe.transform({ dueAt: null, title: null, flag: null, limit: 5 })).toEqual({ dueAt: null, startAt: null, title: null, flag: null, limit: 5 });
	});

	it("still coerces a query-string number and accepts a real value", () => {
		const pipe = new ZodValidationPipe(Schema);

		expect(pipe.transform({ dueAt: "7", title: "x", flag: true, limit: "5" })).toEqual({ dueAt: 7, startAt: null, title: "x", flag: true, limit: 5 });
	});
});
