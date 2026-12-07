// The REST serialization every procedure call shares (plan F-01: split from router.ts): one input → URL (+ body)
// mapping, used by the browser transport and by the server prefetch pipeline alike.
//
// **Design:** one pure function (`resolveRequest`) is the single serializer (Single Responsibility, Don't Repeat
// Yourself): a client and a server can never encode the same input two ways. Pure string work, no RegExp with named
// groups (see `paramNameOf`), so it runs identically on Hermes.

import { flattenQueryParams, isBooleanPrimitive, isNumberPrimitive, isStringPrimitive, type DataValue, type RestMethod, type SerializableInput } from "@workspace/shared";

/** Marks a path segment as a parameter: `/tenants/:tenantSlug` → `tenantSlug`. */
const PARAM_SEGMENT_PREFIX = ":";
const PATH_SEPARATOR = "/";

/**
 * The parameter name of one path segment, or `null` for a literal segment. Plain string operations, never a RegExp
 * with named groups: React Native's engine (Hermes, through the bundle's regex transform) returns no `groups` from
 * `matchAll`, which once left every `:param` unsubstituted on mobile.
 *
 * **How to use:** `paramNameOf(":tenantSlug")` → `"tenantSlug"`; `paramNameOf("kyb")` → `null`.
 * **Where to use:** URL building and query-key derivation (`pathKeyOf`).
 * **Design:** pure string helper, portable to every JavaScript engine the client runs on.
 */
export function paramNameOf(segment: string): string | null {
	return segment.startsWith(PARAM_SEGMENT_PREFIX) && segment.length > PARAM_SEGMENT_PREFIX.length ? segment.slice(PARAM_SEGMENT_PREFIX.length) : null;
}

/**
 * A path template's segments: `/tenants/:tenantSlug/kyb` → `["", "tenants", ":tenantSlug", "kyb"]`.
 *
 * **How to use:** `pathSegmentsOf(def.path).map(paramNameOf)`.
 * **Where to use:** {@link resolveRequest} and `pathKeyOf`.
 * **Design:** the one splitter (DRY), so keys and URLs read a template the same way.
 */
export function pathSegmentsOf(path: string): readonly string[] {
	return path.split(PATH_SEPARATOR);
}

/** How `resolveRequest` routes leftover input keys — defaults to GET with no query overrides. */
export interface ResolveRequestOptions {
	readonly method?: RestMethod | undefined;
	readonly toQuery?: readonly string[] | undefined;
}

/** Result of serializing an input onto a path template. */
export interface ResolvedRequest {
	readonly url: string;
	/** Present for mutations (defaults to `{}` when the input has no body fields). */
	readonly body?: DataValue;
}

/**
 * The single input → REST mapping. `:param` segments consume matching input keys into the path; for GET the remaining
 * keys become the query string; for mutations the remaining keys become the JSON body (except `toQuery` keys, which go
 * to the query string instead). `undefined` values are skipped.
 *
 * The `Input` constraint is what keeps this cast-free: a `SerializableInput` is indexable by any key, so no `Record`
 * re-typing is needed. A mutation always gets a body: the first overload says so in the type, the implementation
 * does it.
 */
export function resolveRequest(
	path: string,
	input: SerializableInput,
	options: ResolveRequestOptions & { readonly method: Exclude<RestMethod, "GET"> },
): ResolvedRequest & { readonly body: DataValue };
export function resolveRequest(path: string, input: SerializableInput, options?: ResolveRequestOptions): ResolvedRequest;
/**
 * The implementation of the overloads above.
 *
 * **How to use:** `resolveRequest("/tenants/:tenantSlug/kyb", { tenantSlug: "acme", page: 2 })` →
 * `{ url: "/tenants/acme/kyb?page=2" }`.
 * **Where to use:** the request layer (browser and mobile) and the server prefetch pipeline.
 * **Design:** the single serializer (SRP, DRY): client and server can never encode one input two ways.
 */
export function resolveRequest(path: string, input: SerializableInput, options?: ResolveRequestOptions): ResolvedRequest {
	const record: Readonly<Record<string, DataValue | undefined>> = input ?? {};
	const method: RestMethod = options?.method ?? "GET";
	const segments = pathSegmentsOf(path);
	const paramNames: readonly string[] = segments.flatMap((segment) => {
		const name = paramNameOf(segment);
		return name === null ? [] : [name];
	});

	const consumed = new Set<string>(paramNames);
	for (const key of options?.toQuery ?? []) consumed.add(key);

	let url = segments
		.map((segment) => {
			const name = paramNameOf(segment);
			return name === null ? segment : encodeURIComponent(stringifyQueryValue(record[name]));
		})
		.join(PATH_SEPARATOR);

	// Leftover keys → query string (GET) or body (mutations); `undefined` values are dropped.
	const leftover: readonly { readonly key: string; readonly value: DataValue }[] = Object.keys(record).flatMap((key) => {
		const value: DataValue | undefined = record[key];
		if (consumed.has(key) || value === undefined) return [];
		return [{ key, value }];
	});

	if (method === "GET") {
		if (leftover.length > 0) {
			url = `${url}${url.includes("?") ? "&" : "?"}${toQueryString(leftover)}`;
		}
		return { url };
	}

	// Mutations: `toQuery` keys ride the query string, everything else is the body.
	const toQueryEntries: readonly { readonly key: string; readonly value: DataValue }[] = (options?.toQuery ?? []).flatMap((key) => {
		const value: DataValue | undefined = record[key];
		if (value === undefined) return [];
		return [{ key, value }];
	});
	if (toQueryEntries.length > 0) {
		url = `${url}${url.includes("?") ? "&" : "?"}${toQueryString(toQueryEntries)}`;
	}

	const body: Record<string, DataValue> = {};
	for (const { key, value } of leftover) body[key] = value;
	return { url, body };
}

/**
 * Query-string serialization shared by GET inputs and mutation `toQuery` keys: nested objects become bracket keys
 * (`filter[status][in]=A,B`) and arrays become comma lists — the list-query grammar the API decodes
 * (`flattenQueryParams` is the inverse of the API's `nestBracketQueryParams`).
 *
 * **Design:** shares the API's grammar through `@workspace/shared` (one definition on both sides).
 */
function toQueryString(entries: readonly { readonly key: string; readonly value: DataValue }[]): string {
	const search = new URLSearchParams();
	for (const { key, value } of entries) {
		for (const [name, serialized] of flattenQueryParams(key, value)) search.append(name, serialized);
	}
	return search.toString();
}

/**
 * Serializes a path-param value without tripping no-base-to-string on arbitrary values.
 *
 * **Design:** narrowing through the shared primitive guards (no `typeof` at the call site).
 */
function stringifyQueryValue(value: DataValue | undefined): string {
	if (value === undefined) return "";
	if (isStringPrimitive(value)) return value;
	if (isNumberPrimitive(value) || isBooleanPrimitive(value)) return String(value);
	if (value === null) return "null";
	// Non-primitive values are normalized to their JSON form (schemas only allow primitives on query strings, so this
	// is defensive only).
	return JSON.stringify(value);
}
