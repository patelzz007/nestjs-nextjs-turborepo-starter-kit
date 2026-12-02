// ============================================
// platform/presentation/http/openapi/openapi-artifact.ts - the committed OpenAPI artifact
// ============================================
// `docs/generated/openapi.json` is the exported OpenAPI document (ADR 022):
// reviewable in a diff, consumable by external tooling (client generators,
// contract tests, API gateways) without booting the API.
//
// It must be byte-for-byte reproducible, so the document is serialized with
// EVERY object's keys sorted (Swagger's own key order follows decorator and
// module registration order, which is an implementation detail), two-space
// indentation and a trailing newline. Array order is kept — it is meaningful
// (`required`, `enum`, `allOf`, parameter order).
//
//   pnpm --filter @workspace/api openapi:export   # rewrite the artifact
//   e2e/openapi-artifact.e2e-spec.ts             # fails when it is stale

import type { OpenAPIObject } from "@nestjs/swagger";
import { isArrayValue, isJsonPrimitive, JsonValueSchema, type JsonValue } from "@workspace/shared";

/** Repository-relative path of the committed artifact. */
export const OPENAPI_ARTIFACT_PATH = "docs/generated/openapi.json";

/** Indentation of the serialized artifact (spaces). */
const ARTIFACT_INDENT = 2;

/** A copy of `value` whose objects list their keys in sorted order, at every depth. */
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

/** Comparator results for `Array.prototype.sort`. */
const SORTS_BEFORE = -1;
const SORTS_AFTER = 1;

/**
 * Orders object entries by key in UTF-16 code-unit order (the same order a plain `sort()` of the keys gives).
 * An object's keys are unique, so two entries never compare equal.
 */
function byKey([left]: readonly [string, JsonValue], [right]: readonly [string, JsonValue]): number {
	return left < right ? SORTS_BEFORE : SORTS_AFTER;
}

/**
 * Serialize an OpenAPI document deterministically: plain JSON (a round trip
 * drops `undefined` members), validated as JSON, keys sorted, stable indent,
 * trailing newline.
 */
export function serializeOpenApiArtifact(document: OpenAPIObject): string {
	const json: JsonValue = JsonValueSchema.parse(JSON.parse(JSON.stringify(document)));
	return `${JSON.stringify(sortJsonKeys(json), null, ARTIFACT_INDENT)}\n`;
}
