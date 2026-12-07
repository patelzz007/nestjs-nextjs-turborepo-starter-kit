// ============================================
// export-json.ts — database rows as the JSON a "Download my data" archive holds
// ============================================
// Design: pure functions; the result is parsed back through `JsonValueSchema`, so an export is always valid JSON.

import { JsonValueSchema, type JsonValue } from "@kit/core/contracts";
import { z } from "zod";

const BigIntSchema = z.bigint();

/** A value `JSON.stringify` hands its replacer for a database row. */
type JsonReplacerValue = bigint | object | string | number | boolean | null;

/**
 * Epoch-millisecond columns (BigInt) as JSON numbers; null stays null.
 *
 * **How to use:** `{ createdAt: epochOrNullJson(row.createdAt) }`.
 * **Where to use:** an exporter mapping a row by hand.
 * **Design:** pure function.
 */
export function epochOrNullJson(value: bigint | null): number | null {
	return value === null ? null : Number(value);
}

/**
 * Database rows as export JSON: BigInt columns (epoch milliseconds, counters) become numbers, `Date`s ISO strings,
 * JSON columns stay JSON.
 *
 * **How to use:** `return { records: rows.length, data: rowsToJson(rows) }`.
 * **Where to use:** a `PersonalDataExporter` returning rows as they are.
 * **Design:** pure function (serialise → validate).
 */
export function rowsToJson(rows: readonly object[]): JsonValue {
	// The replacer sees every value; a BigInt (which `JSON.stringify` refuses) comes back as a number.
	const text = JSON.stringify(rows, (_key: string, value: JsonReplacerValue): JsonReplacerValue => {
		const big = BigIntSchema.safeParse(value);
		return big.success ? Number(big.data) : value;
	});
	return JsonValueSchema.parse(JSON.parse(text));
}
