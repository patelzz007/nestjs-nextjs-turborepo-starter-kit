import { z } from "zod";

import { JsonPrimitiveSchema, JsonValueSchema, type JsonValue } from "./json";

/** Values that can appear in a `catch` clause at runtime. */
export type CaughtValue = Error | undefined | JsonValue;

/** Values that can appear in a `catch` clause at runtime. */
export const CaughtValueSchema: z.ZodType<CaughtValue> = z.union([z.instanceof(Error), z.undefined(), JsonValueSchema]);

/**
 * What a log line says about a caught value: an Error's message, a thrown primitive as its text, anything else as
 * JSON. Narrow the caught value at the `catch` first: `caughtValueMessage(CaughtValueSchema.safeParse(error).data)`
 * (a value the schema does not recognise arrives as `undefined`).
 *
 * **How to use:** as above.
 * **Where to use:** log lines and alert facts about a caught value.
 * **Design:** pure, total normaliser.
 */
export function caughtValueMessage(value: CaughtValue): string {
	if (value instanceof Error) {
		return value.message;
	}
	if (value === undefined) {
		return "undefined";
	}
	const primitive = JsonPrimitiveSchema.safeParse(value);
	return primitive.success ? String(primitive.data) : JSON.stringify(value);
}

/**
 * A caught value as an Error, for a `cause` or a rethrow: an Error stays itself, anything else (a thrown string, a
 * rejection with a plain object) becomes an Error carrying {@link caughtValueMessage}. Narrow at the `catch` first:
 * `caughtValueError(CaughtValueSchema.safeParse(error).data)`.
 *
 * **How to use:** as above.
 * **Where to use:** `cause` fields and rethrows.
 * **Design:** pure, total normaliser (identity for an Error).
 */
export function caughtValueError(value: CaughtValue): Error {
	return value instanceof Error ? value : new Error(caughtValueMessage(value));
}
