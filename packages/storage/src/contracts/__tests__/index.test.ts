import { describe, expect, it } from "vitest";

import { StorageObjectLocatorSchema, StorageProviderSchema } from "../index";

describe("the contracts", () => {
	it("name the three providers", () => {
		expect(StorageProviderSchema.options).toStrictEqual(["local", "s3", "firebase"]);
	});

	it("parse a locator, with or without a revision, and refuse an empty path or an extra field", () => {
		expect(StorageObjectLocatorSchema.parse({ provider: "s3", container: "bucket", path: "a/b.png" })).toStrictEqual({ provider: "s3", container: "bucket", path: "a/b.png" });
		expect(StorageObjectLocatorSchema.safeParse({ provider: "s3", container: "bucket", path: "a", revision: null }).success).toBe(true);
		expect(StorageObjectLocatorSchema.safeParse({ provider: "s3", container: "bucket", path: "" }).success).toBe(false);
		expect(StorageObjectLocatorSchema.safeParse({ provider: "s3", container: "bucket", path: "a", extra: 1 }).success).toBe(false);
	});
});
