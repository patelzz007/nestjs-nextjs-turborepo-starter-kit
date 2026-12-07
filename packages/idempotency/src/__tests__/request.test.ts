import { AppError } from "@kit/core";
import { describe, expect, it } from "vitest";

import { IdempotencyPrincipalRequiredError, IdempotencyUnsupportedContentTypeError } from "../errors";
import {
	buildIdempotencyScope,
	canonicalJson,
	hashIdempotentRequest,
	parseIdempotencyKeyHeader,
	readIdempotentRequestBody,
	type IdempotencyScopeParts,
	type IdempotentRequestFingerprint,
	type ParsedRequestBody,
} from "../request";

describe("parseIdempotencyKeyHeader", () => {
	it("returns undefined when the header is absent", () => {
		expect(parseIdempotencyKeyHeader(undefined)).toBeUndefined();
	});

	it("accepts a UUID and trims surrounding whitespace", () => {
		expect(parseIdempotencyKeyHeader(" 3f1c2a9e-1b7d-4c55-9a55-2d3c1f9a7b10 ")).toBe("3f1c2a9e-1b7d-4c55-9a55-2d3c1f9a7b10");
	});

	it.each([
		["too short", "abc"],
		["too long", "a".repeat(129)],
		["illegal characters", "key with spaces!"],
		["empty", ""],
	])("rejects a %s key with 400 VALIDATION_ERROR", (_label: string, value: string) => {
		expect(() => parseIdempotencyKeyHeader(value)).toThrow(expect.objectContaining({ code: "VALIDATION_ERROR" }));
	});

	it("rejects the header sent more than once", () => {
		expect(() => parseIdempotencyKeyHeader(["key-00000001", "key-00000002"])).toThrow(AppError);
	});
});

describe("canonicalJson", () => {
	it("sorts object keys recursively", () => {
		expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe('{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}');
	});

	it("serializes primitives like JSON.stringify", () => {
		expect(canonicalJson("x")).toBe('"x"');
		expect(canonicalJson(1.5)).toBe("1.5");
		expect(canonicalJson(false)).toBe("false");
		expect(canonicalJson(null)).toBe("null");
	});

	it("preserves array order", () => {
		expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
	});
});

describe("hashIdempotentRequest", () => {
	const base: IdempotentRequestFingerprint = { method: "POST", url: "/api/v1/product", body: { kind: "json", value: { name: "Mug", price: 12 } } };

	it("is stable for semantically identical payloads", () => {
		expect(hashIdempotentRequest(base)).toBe(hashIdempotentRequest({ method: "post", url: "/api/v1/product", body: { kind: "json", value: { price: 12, name: "Mug" } } }));
	});

	it("changes when the body, URL or method changes", () => {
		const hash: string = hashIdempotentRequest(base);

		expect(hashIdempotentRequest({ ...base, body: { kind: "json", value: { name: "Mug", price: 13 } } })).not.toBe(hash);
		expect(hashIdempotentRequest({ ...base, url: "/api/v1/product?dryRun=true" })).not.toBe(hash);
		expect(hashIdempotentRequest({ ...base, method: "PUT" })).not.toBe(hash);
	});

	it("distinguishes NO body from a JSON null body", () => {
		expect(hashIdempotentRequest({ ...base, body: { kind: "none" } })).not.toBe(hashIdempotentRequest({ ...base, body: { kind: "json", value: null } }));
	});

	it("keeps the digest stored records were written with: SHA-256 of the key-sorted canonical JSON", () => {
		// sha256('{"body":{"kind":"none"},"method":"POST","url":"/x"}')
		expect(hashIdempotentRequest({ method: "post", url: "/x", body: { kind: "none" } })).toBe("b691319b546e17864b61315f7f2793a6e1f00dd1171e61ea899e755e1c8965b8");
	});
});

describe("readIdempotentRequestBody", () => {
	it("fingerprints a JSON body and an absent body", () => {
		expect(readIdempotentRequestBody({ contentType: "application/json; charset=utf-8", body: { kind: "json", value: { a: 1 } } })).toEqual({ kind: "json", value: { a: 1 } });
		expect(readIdempotentRequestBody({ contentType: "Application/Merge-Patch+JSON", body: { kind: "json", value: [] } })).toEqual({ kind: "json", value: [] });
		expect(readIdempotentRequestBody({ contentType: undefined, body: { kind: "absent" } })).toEqual({ kind: "none" });
		expect(readIdempotentRequestBody({ contentType: " ", body: { kind: "absent" } })).toEqual({ kind: "none" });
	});

	it.each([
		["multipart upload", "multipart/form-data; boundary=x", { kind: "absent" }],
		["form post", "application/x-www-form-urlencoded", { kind: "json", value: { a: "1" } }],
		["raw bytes", "application/octet-stream", { kind: "not_json" }],
	] satisfies [string, string, ParsedRequestBody][])(
		"refuses a %s with 415 instead of fingerprinting it as 'no body'",
		(_label: string, contentType: string, body: ParsedRequestBody) => {
			expect(() => readIdempotentRequestBody({ contentType, body })).toThrow(IdempotencyUnsupportedContentTypeError);
		},
	);

	it("refuses a body that is not JSON even without a content type", () => {
		expect(() => readIdempotentRequestBody({ contentType: undefined, body: { kind: "not_json" } })).toThrow(IdempotencyUnsupportedContentTypeError);
	});
});

describe("buildIdempotencyScope", () => {
	const parts: IdempotencyScopeParts = { principal: "user:user-1", tenant: "org:org-a:loc:-", method: "post", route: "/api/v1/product" };
	const MAX = 200;

	it("namespaces keys by principal, tenant, method and route template", () => {
		expect(buildIdempotencyScope(parts, MAX)).toBe("http:user:user-1|org:org-a:loc:-|POST /api/v1/product");
		expect(buildIdempotencyScope({ ...parts, principal: "user:user-2" }, MAX)).not.toBe(buildIdempotencyScope(parts, MAX));
		expect(buildIdempotencyScope({ ...parts, tenant: "org:org-b:loc:-" }, MAX)).not.toBe(buildIdempotencyScope(parts, MAX));
	});

	it("refuses an anonymous request (401)", () => {
		expect(() => buildIdempotencyScope({ ...parts, principal: undefined }, MAX)).toThrow(IdempotencyPrincipalRequiredError);
	});

	it("hashes a scope longer than the column to fit", () => {
		const scope: string = buildIdempotencyScope({ ...parts, route: `/api/v1/${"x".repeat(300)}` }, MAX);

		expect(scope.length).toBeLessThanOrEqual(MAX);
		expect(scope).toMatch(/^http:sha256:[0-9a-f]{64}$/u);
	});
});
