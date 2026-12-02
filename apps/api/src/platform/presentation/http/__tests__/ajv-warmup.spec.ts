import Ajv from "ajv";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { CompletePasskeyRegistrationSchema } from "@workspace/shared";

import { AJV_WARMUP_BATCH_SIZE, collectSchemas, warmupAjvValidators } from "../ajv-warmup";
import { ZodValidationPipe } from "../validation/pipes/zod-validation.pipe";

/** Fresh schemas (validators are cached per schema reference), more than one batch of them. */
function schemas(count: number): z.ZodType[] {
	return Array.from({ length: count }, (_unused: undefined, position: number): z.ZodType => z.object({ [`field${String(position)}`]: z.string().min(1) }).strict());
}

afterEach((): void => {
	vi.restoreAllMocks();
});

describe("warmupAjvValidators", () => {
	it("compiles nothing while the caller runs, then every schema in batches between turns of the event loop", async () => {
		const warmup = vi.spyOn(ZodValidationPipe, "warmup");
		const all = schemas(AJV_WARMUP_BATCH_SIZE * 2 + 1);

		const done = warmupAjvValidators(all);
		// Started from bootstrap after `listen`: the boot code that follows it is never held up.
		expect(warmup).not.toHaveBeenCalled();

		// One turn of the event loop runs one batch, leaving the rest for later turns.
		await new Promise<void>((resolve): void => {
			setImmediate(resolve);
		});
		expect(warmup).toHaveBeenCalledTimes(AJV_WARMUP_BATCH_SIZE);

		await expect(done).resolves.toBe(all.length);
		expect(warmup).toHaveBeenCalledTimes(all.length);
	});

	it("hands requests the validators it compiled: a pipe for a warmed schema compiles nothing", async () => {
		const [schema] = schemas(1);
		if (schema === undefined) {
			throw new Error("no schema");
		}
		await warmupAjvValidators([schema]);
		const compile = vi.spyOn(Ajv.prototype, "compile");

		expect(new ZodValidationPipe(schema).transform({ field0: "value" })).toEqual({ field0: "value" });
		expect(compile).not.toHaveBeenCalled();
	});

	it("skips a schema JSON Schema cannot express, leaving it to the pipe's first use, and warms the rest", async () => {
		const [plain] = schemas(1);
		if (plain === undefined) {
			throw new Error("no schema");
		}

		await expect(warmupAjvValidators([z.object({ at: z.date() }), plain])).resolves.toBe(1);
	});

	it("checks a request on its input side, so a schema with a transform (a passkey's reported transports) compiles and validates", () => {
		const pipe = new ZodValidationPipe(CompletePasskeyRegistrationSchema);
		expect(() => {
			ZodValidationPipe.warmup(CompletePasskeyRegistrationSchema);
		}).not.toThrow();
		expect(() => pipe.transform({ challengeId: "not-a-uuid" })).toThrow();
	});
});

describe("collectSchemas", () => {
	it("collects a schema handed to it, and nothing from a value that is not an object", () => {
		const schema = z.string();

		expect(collectSchemas(schema)).toEqual([schema]);
		expect(collectSchemas("not a contract")).toEqual([]);
	});

	it("walks nested leaves and arrays of leaves, skipping empty slots and bare values", () => {
		const login = z.object({ email: z.email() });
		const listed = z.object({ page: z.number() });
		const loose = z.string();

		expect(collectSchemas({ auth: { login }, missing: null, pages: [{ listed }, loose, "label"], count: 3 })).toEqual([login, listed]);
	});
});
