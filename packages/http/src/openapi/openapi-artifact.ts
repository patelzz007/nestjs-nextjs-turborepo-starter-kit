// ============================================
// openapi/openapi-artifact.ts — an OpenAPI document as a reproducible, committable file
// ============================================
// A committed OpenAPI document is reviewable in a diff and consumable by external tooling (client generators, contract
// tests, API gateways) without booting the service. It must be byte-for-byte reproducible, so the document is
// serialized with EVERY object's keys sorted (Swagger's own key order follows decorator and module registration
// order, an implementation detail), two-space indentation and a trailing newline. Array order is kept — it is
// meaningful (`required`, `enum`, `allOf`, parameter order).
//
// Design: pure functions (no I/O — where the file lives and when it is written are the product's choice).

import { isArrayValue, isJsonPrimitive, JsonValueSchema, type JsonValue } from "@kit/core/contracts";
import type { OpenAPIObject } from "@nestjs/swagger";

/** Indentation of the serialized artifact (spaces). */
const ARTIFACT_INDENT = 2;

/** Comparator results for `Array.prototype.sort`. */
const SORTS_BEFORE = -1;
const SORTS_AFTER = 1;

/**
 * Orders object entries by key in UTF-16 code-unit order (the same order a plain `sort()` of the keys gives). An
 * object's keys are unique, so two entries never compare equal.
 *
 * **Design:** comparator (pure).
 */
function byKey([left]: readonly [string, JsonValue], [right]: readonly [string, JsonValue]): number {
	return left < right ? SORTS_BEFORE : SORTS_AFTER;
}

/**
 * A copy of `value` whose objects list their keys in sorted order, at every depth (arrays keep their order).
 *
 * **How to use:** `JSON.stringify(sortJsonKeys(value))` for a canonical JSON text.
 * **Where to use:** any JSON that is committed or hashed and must not change with key order.
 * **Design:** pure recursive function.
 */
export function sortJsonKeys(value: JsonValue): JsonValue {
	if (isArrayValue(value)) {
		return value.map((entry: JsonValue): JsonValue => sortJsonKeys(entry));
	}
	if (isJsonPrimitive(value)) {
		return value;
	}
	const sorted: Record<string, JsonValue> = {};
	for (const [key, entry] of Object.entries(value).sort(byKey)) {
		sorted[key] = sortJsonKeys(entry);
	}
	return sorted;
}

/**
 * An OpenAPI document serialized deterministically: plain JSON (a round trip drops `undefined` members), validated
 * as JSON, keys sorted, two-space indent, trailing newline.
 *
 * **How to use:** `await expect(serializeOpenApiArtifact(SwaggerModule.createDocument(app, config))).toMatchFileSnapshot(path)`.
 * **Where to use:** the test (or script) that keeps a committed OpenAPI file in step with the code.
 * **Design:** pure function.
 */
export function serializeOpenApiArtifact(document: OpenAPIObject): string {
	const json: JsonValue = JsonValueSchema.parse(JSON.parse(JSON.stringify(document)));
	return `${JSON.stringify(sortJsonKeys(json), null, ARTIFACT_INDENT)}\n`;
}
